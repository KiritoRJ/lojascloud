import { QuickQuoteClientPayload } from '../types/quickQuote';
import { formatCurrency } from '../utils';

export interface GeneratedQuickQuotePng {
  dataUrl: string;
  blob: Blob;
  file: File;
  fileName: string;
  sizeBytes: number;
  width: number;
  height: number;
}

const CANVAS_WIDTH = 1080;
const BASE_HEIGHT = 1620;

const COLORS = {
  bgTop: '#F8FAFC',
  bgBottom: '#EDF1F6',
  black: '#0C0D10',
  darkSlate: '#111318',
  orange: '#FF6B00',
  orangeBright: '#FF851B',
  orangeDeep: '#EA580C',
  gold: '#FFC700',
  white: '#FFFFFF',
  textDark: '#0F172A',
  textMuted: '#334155',
  partPillBg: '#CBD2DD',
  cardSoft: '#EAEFF5',
  green: '#16A34A',
  greenBright: '#22C55E',
  red: '#DC2626',
  redBright: '#EF4444',
};

function drawRoundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number | [number, number, number, number]
) {
  const [tl, tr, br, bl] = Array.isArray(r) ? r : [r, r, r, r];
  ctx.beginPath();
  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (lines.length >= maxLines) {
        current = '';
        break;
      }
      if (ctx.measureText(word).width > maxWidth) {
        let trimmed = word;
        while (trimmed.length > 3 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
          trimmed = trimmed.slice(0, -1);
        }
        current = `${trimmed}...`;
      } else {
        current = word;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function fitTextFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxFontSize: number,
  minFontSize: number,
  weight = '800',
  italic = false
): number {
  let size = maxFontSize;
  const family = '"Plus Jakarta Sans", "DM Sans", system-ui, -apple-system, sans-serif';
  while (size > minFontSize) {
    ctx.font = `${italic ? 'italic ' : ''}${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
    size -= 2;
  }
  return minFontSize;
}

function loadImageElement(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    if (!src.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawCheckBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  bgColor: string,
  ringColor?: string
) {
  ctx.save();
  if (ringColor) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
    ctx.fillStyle = ringColor;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = bgColor;
  ctx.fill();

  ctx.strokeStyle = COLORS.white;
  ctx.lineWidth = Math.max(2.6, radius * 0.24);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - radius * 0.44, cy + radius * 0.04);
  ctx.lineTo(cx - radius * 0.12, cy + radius * 0.36);
  ctx.lineTo(cx + radius * 0.46, cy - radius * 0.32);
  ctx.stroke();
  ctx.restore();
}

function drawCrossBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  bgColor: string,
  ringColor?: string
) {
  ctx.save();
  if (ringColor) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius + 4, 0, Math.PI * 2);
    ctx.fillStyle = ringColor;
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = bgColor;
  ctx.fill();

  ctx.strokeStyle = COLORS.white;
  ctx.lineWidth = Math.max(2.6, radius * 0.23);
  ctx.lineCap = 'round';
  const offset = radius * 0.36;
  ctx.beginPath();
  ctx.moveTo(cx - offset, cy - offset);
  ctx.lineTo(cx + offset, cy + offset);
  ctx.moveTo(cx + offset, cy - offset);
  ctx.lineTo(cx - offset, cy + offset);
  ctx.stroke();
  ctx.restore();
}

function drawTiccellVectorEmblem(ctx: CanvasRenderingContext2D, cx: number, cy: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.22);

  // Corpo inclinado do smartphone
  drawRoundRectPath(ctx, -46, -74, 92, 148, 16);
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fill();
  ctx.lineWidth = 6.5;
  ctx.strokeStyle = COLORS.white;
  ctx.stroke();

  // Botão inferior do aparelho
  drawRoundRectPath(ctx, -12, 56, 24, 6, 3);
  ctx.fillStyle = COLORS.white;
  ctx.fill();

  // Engrenagem laranja centralizada
  ctx.save();
  ctx.translate(6, -2);
  const teeth = 8;
  const outerR = 38;
  const innerR = 27;
  ctx.beginPath();
  for (let i = 0; i < teeth * 2; i++) {
    const angle = (i * Math.PI) / teeth;
    const r = i % 2 === 0 ? outerR : innerR;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const gearGrad = ctx.createLinearGradient(-35, -35, 35, 35);
  gearGrad.addColorStop(0, '#FF8C1A');
  gearGrad.addColorStop(1, '#FF5A00');
  ctx.fillStyle = gearGrad;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.black;
  ctx.fill();
  ctx.restore();

  // Arco orbital laranja (swoosh)
  ctx.beginPath();
  ctx.moveTo(-64, 24);
  ctx.bezierCurveTo(-48, 68, 42, 62, 66, -12);
  ctx.bezierCurveTo(46, 48, -32, 56, -54, 16);
  ctx.closePath();
  ctx.fillStyle = COLORS.orange;
  ctx.fill();

  ctx.restore();
}

function drawSmartphoneIllustration(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number
) {
  ctx.save();

  // Sombra suave no chão
  const floorGrad = ctx.createRadialGradient(
    x + w * 0.5,
    y + h - 8,
    10,
    x + w * 0.5,
    y + h - 8,
    w * 0.54
  );
  floorGrad.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
  floorGrad.addColorStop(0.65, 'rgba(15, 23, 42, 0.08)');
  floorGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = floorGrad;
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, y + h - 6, w * 0.52, 22, 0, 0, Math.PI * 2);
  ctx.fill();

  // 1. Aparelho traseiro (esquerdo, levemente atrás)
  const bx = x + 6;
  const by = y + 18;
  const bw = w * 0.55;
  const bh = h - 42;

  ctx.save();
  drawRoundRectPath(ctx, bx, by, bw, bh, 28);
  const backGrad = ctx.createLinearGradient(bx, by, bx + bw, by + bh);
  backGrad.addColorStop(0, '#333842');
  backGrad.addColorStop(0.35, '#1D2128');
  backGrad.addColorStop(1, '#101216');
  ctx.fillStyle = backGrad;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#4B5563';
  ctx.stroke();

  // Reflexo lateral metálico traseiro
  drawRoundRectPath(ctx, bx + 4, by + 10, 7, bh - 20, 4);
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fill();

  // Ilha de câmeras quádrupla
  const camBoxX = bx + 18;
  const camBoxY = by + 18;
  const camBoxW = bw * 0.42;
  const camBoxH = camBoxW * 1.46;
  drawRoundRectPath(ctx, camBoxX, camBoxY, camBoxW, camBoxH, 14);
  ctx.fillStyle = '#090B0E';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#374151';
  ctx.stroke();

  const lensPositions = [
    [camBoxX + camBoxW * 0.29, camBoxY + camBoxH * 0.22, 11],
    [camBoxX + camBoxW * 0.29, camBoxY + camBoxH * 0.5, 11],
    [camBoxX + camBoxW * 0.29, camBoxY + camBoxH * 0.78, 11],
    [camBoxX + camBoxW * 0.72, camBoxY + camBoxH * 0.22, 9],
  ];
  for (const [lx, ly, lr] of lensPositions) {
    ctx.beginPath();
    ctx.arc(lx, ly, lr, 0, Math.PI * 2);
    ctx.fillStyle = '#1E293B';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#64748B';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(lx, ly, lr * 0.52, 0, Math.PI * 2);
    ctx.fillStyle = '#020617';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(lx - lr * 0.22, ly - lr * 0.22, lr * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(147, 197, 253, 0.75)';
    ctx.fill();
  }

  // Flash LED
  ctx.beginPath();
  ctx.arc(camBoxX + camBoxW * 0.72, camBoxY + camBoxH * 0.5, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FDE68A';
  ctx.fill();
  ctx.restore();

  // 2. Aparelho frontal (direito, à frente)
  const fx = x + w * 0.37;
  const fy = y + 4;
  const fw = w * 0.61;
  const fh = h - 22;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.24)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetX = -6;
  ctx.shadowOffsetY = 10;
  drawRoundRectPath(ctx, fx, fy, fw, fh, 30);
  ctx.fillStyle = '#0F1115';
  ctx.fill();
  ctx.restore();

  // Borda metálica externa
  drawRoundRectPath(ctx, fx, fy, fw, fh, 30);
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#475569';
  ctx.stroke();

  // Tela interna com wallpaper colorido vibrante
  const sx = fx + 10;
  const sy = fy + 11;
  const sw = fw - 20;
  const sh = fh - 22;

  ctx.save();
  drawRoundRectPath(ctx, sx, sy, sw, sh, 22);
  ctx.clip();

  // Fundo azul vibrante
  const screenBg = ctx.createLinearGradient(sx, sy, sx + sw, sy + sh);
  screenBg.addColorStop(0, '#4F46E5');
  screenBg.addColorStop(0.55, '#2563EB');
  screenBg.addColorStop(1, '#312E81');
  ctx.fillStyle = screenBg;
  ctx.fillRect(sx, sy, sw, sh);

  // Forma lima-amarelo superior esquerda
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + sw * 0.85, sy);
  ctx.bezierCurveTo(sx + sw * 0.55, sy + sh * 0.25, sx + sw * 0.72, sy + sh * 0.48, sx, sy + sh * 0.55);
  ctx.closePath();
  const limeGrad = ctx.createLinearGradient(sx, sy, sx + sw * 0.7, sy + sh * 0.5);
  limeGrad.addColorStop(0, '#BEF264');
  limeGrad.addColorStop(0.7, '#84CC16');
  limeGrad.addColorStop(1, '#4D7C0F');
  ctx.fillStyle = limeGrad;
  ctx.fill();

  // Onda laranja inferior
  ctx.beginPath();
  ctx.moveTo(sx, sy + sh);
  ctx.lineTo(sx + sw, sy + sh);
  ctx.lineTo(sx + sw, sy + sh * 0.58);
  ctx.bezierCurveTo(sx + sw * 0.65, sy + sh * 0.62, sx + sw * 0.35, sy + sh * 0.82, sx, sy + sh * 0.74);
  ctx.closePath();
  const orangeWave = ctx.createLinearGradient(sx, sy + sh * 0.65, sx + sw, sy + sh);
  orangeWave.addColorStop(0, '#FB923C');
  orangeWave.addColorStop(0.6, '#F97316');
  orangeWave.addColorStop(1, '#EA580C');
  ctx.fillStyle = orangeWave;
  ctx.fill();

  // Esfera translúcida luminosa (estilo Galaxy)
  const bubbleGrad = ctx.createRadialGradient(
    sx + sw * 0.62,
    sy + sh * 0.38,
    12,
    sx + sw * 0.68,
    sy + sh * 0.42,
    sw * 0.52
  );
  bubbleGrad.addColorStop(0, 'rgba(255, 255, 255, 0.92)');
  bubbleGrad.addColorStop(0.42, 'rgba(216, 180, 254, 0.72)');
  bubbleGrad.addColorStop(0.75, 'rgba(56, 189, 248, 0.45)');
  bubbleGrad.addColorStop(1, 'rgba(30, 58, 138, 0.1)');
  ctx.beginPath();
  ctx.arc(sx + sw * 0.68, sy + sh * 0.42, sw * 0.48, 0, Math.PI * 2);
  ctx.fillStyle = bubbleGrad;
  ctx.fill();

  // Reflexo diagonal suave no vidro
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(sx + sw * 0.45, sy);
  ctx.lineTo(sx, sy + sh * 0.55);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.fill();

  // Câmera frontal punch-hole
  ctx.beginPath();
  ctx.arc(sx + sw * 0.5, sy + 14, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = '#090B0E';
  ctx.fill();

  ctx.restore();
  ctx.restore();
}

function drawBrushStrokeBanner(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colorStart: string,
  colorEnd: string,
  tiltRad = -0.025
) {
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(tiltRad);

  const hw = w / 2;
  const hh = h / 2;

  ctx.beginPath();
  ctx.moveTo(-hw + 14, -hh + 4);
  ctx.lineTo(-hw * 0.3, -hh - 4);
  ctx.lineTo(hw * 0.4, -hh + 2);
  ctx.lineTo(hw - 10, -hh - 3);
  // Borda direita estilo pincelada
  ctx.lineTo(hw + 16, -hh + 12);
  ctx.lineTo(hw - 6, -hh * 0.25);
  ctx.lineTo(hw + 12, hh * 0.15);
  ctx.lineTo(hw - 10, hh * 0.55);
  ctx.lineTo(hw + 10, hh - 8);
  // Fundo irregular
  ctx.lineTo(hw * 0.3, hh + 3);
  ctx.lineTo(-hw * 0.4, hh - 2);
  ctx.lineTo(-hw + 10, hh + 4);
  // Borda esquerda estilo pincelada
  ctx.lineTo(-hw - 18, hh - 10);
  ctx.lineTo(-hw + 4, hh * 0.3);
  ctx.lineTo(-hw - 14, -hh * 0.15);
  ctx.lineTo(-hw + 6, -hh * 0.55);
  ctx.closePath();

  const grad = ctx.createLinearGradient(-hw, -hh, hw, hh);
  grad.addColorStop(0, colorStart);
  grad.addColorStop(1, colorEnd);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

function drawShieldCheckIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.translate(cx, cy);

  const traceShield = (s: number) => {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.88, -s * 0.68);
    ctx.lineTo(s * 0.84, s * 0.18);
    ctx.bezierCurveTo(s * 0.8, s * 0.68, s * 0.32, s * 0.96, 0, s * 1.08);
    ctx.bezierCurveTo(-s * 0.32, s * 0.96, -s * 0.8, s * 0.68, -s * 0.84, s * 0.18);
    ctx.lineTo(-s * 0.88, -s * 0.68);
    ctx.closePath();
  };

  // Escudo externo laranja
  ctx.shadowColor = 'rgba(0,0,0,0.22)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 5;
  traceShield(size);
  ctx.fillStyle = COLORS.orange;
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Escudo intermediário escuro
  traceShield(size * 0.84);
  ctx.fillStyle = COLORS.black;
  ctx.fill();

  // Contorno interno laranja sutil
  traceShield(size * 0.72);
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = COLORS.orangeBright;
  ctx.stroke();

  // Check branco forte central
  ctx.strokeStyle = COLORS.white;
  ctx.lineWidth = size * 0.18;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-size * 0.34, size * 0.04);
  ctx.lineTo(-size * 0.08, size * 0.32);
  ctx.lineTo(size * 0.38, -size * 0.24);
  ctx.stroke();

  ctx.restore();
}

function drawStopwatchSpeedIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy);

  // Linhas de velocidade à esquerda
  ctx.fillStyle = COLORS.white;
  [-18, -6, 6, 18].forEach((ly, idx) => {
    const len = idx % 2 === 0 ? 34 : 26;
    drawRoundRectPath(ctx, -r - len - 2, ly - 3, len, 6, 3);
    ctx.fill();
  });

  // Botão superior do cronômetro
  drawRoundRectPath(ctx, -8, -r - 12, 16, 10, 3);
  ctx.fill();

  // Círculo do relógio
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.lineWidth = 7;
  ctx.strokeStyle = COLORS.white;
  ctx.stroke();

  // Ponteiro interno
  ctx.beginPath();
  ctx.moveTo(0, -r * 0.52);
  ctx.lineTo(0, 4);
  ctx.lineTo(r * 0.42, -r * 0.2);
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = COLORS.white;
  ctx.stroke();

  ctx.restore();
}

function drawQualityRibbonIcon(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy - 6);

  // Fitas inferiores
  ctx.fillStyle = COLORS.orange;
  ctx.beginPath();
  ctx.moveTo(-16, r * 0.5);
  ctx.lineTo(-24, r + 24);
  ctx.lineTo(-8, r + 14);
  ctx.lineTo(0, r + 24);
  ctx.lineTo(0, r * 0.5);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(16, r * 0.5);
  ctx.lineTo(24, r + 24);
  ctx.lineTo(8, r + 14);
  ctx.lineTo(0, r + 24);
  ctx.lineTo(0, r * 0.5);
  ctx.closePath();
  ctx.fill();

  // Medalha recortada dourada/laranja
  const points = 12;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points;
    const rad = i % 2 === 0 ? r + 6 : r - 1;
    const px = Math.cos(angle) * rad;
    const py = Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  const medalGrad = ctx.createLinearGradient(-r, -r, r, r);
  medalGrad.addColorStop(0, '#FFD426');
  medalGrad.addColorStop(1, '#FF7A00');
  ctx.fillStyle = medalGrad;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.66, 0, Math.PI * 2);
  ctx.fillStyle = COLORS.black;
  ctx.fill();

  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(-r * 0.3, 2);
  ctx.lineTo(-r * 0.08, r * 0.25);
  ctx.lineTo(r * 0.34, -r * 0.22);
  ctx.stroke();

  ctx.restore();
}

function drawSplitBrandWordmark(
  ctx: CanvasRenderingContext2D,
  rawName: string,
  x: number,
  y: number,
  maxWidth: number,
  fontSize: number,
  primaryColor = COLORS.white,
  accentColor = COLORS.orangeBright
) {
  const clean = (rawName || 'Ticcell').trim();
  const family = '"Plus Jakarta Sans", "DM Sans", system-ui, sans-serif';
  let size = fontSize;

  ctx.font = `900 ${size}px ${family}`;
  while (ctx.measureText(clean).width > maxWidth && size > 26) {
    size -= 2;
    ctx.font = `900 ${size}px ${family}`;
  }

  let part1 = clean;
  let part2 = '';

  const lower = clean.toLowerCase();
  if (lower.startsWith('ticcell')) {
    part1 = clean.slice(0, 3);
    part2 = clean.slice(3, 7);
  } else if (clean.includes(' ')) {
    const tokens = clean.split(/\s+/);
    part1 = tokens[0];
    part2 = ` ${tokens.slice(1).join(' ')}`;
    // Evita cabeçalho enorme se nome completo tiver muitas palavras
    if (ctx.measureText(clean).width > maxWidth * 0.95 && tokens.length > 2) {
      part1 = tokens[0];
      part2 = ` ${tokens[1]}`;
    }
  } else if (clean.length >= 6) {
    const mid = Math.ceil(clean.length / 2);
    part1 = clean.slice(0, mid);
    part2 = clean.slice(mid);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = primaryColor;
  ctx.fillText(part1, x, y);
  const w1 = ctx.measureText(part1).width;
  if (part2) {
    ctx.fillStyle = accentColor;
    ctx.fillText(part2, x + w1, y);
  }
}

function resolveDisplayBrandTitle(payload: QuickQuoteClientPayload): string {
  const raw = (payload.storeTradeName || payload.storeName || 'Ticcell').trim();
  if (!raw || raw.toLowerCase() === 'minha assistência' || raw.toLowerCase() === 'minha assistencia') {
    return 'Ticcell';
  }
  if (/ticcell/i.test(raw)) return 'Ticcell';
  return raw;
}

function drawHighlightedWarrantyParagraph(
  ctx: CanvasRenderingContext2D,
  text: string,
  days: number,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number
): number {
  const family = '"Plus Jakarta Sans", "DM Sans", system-ui, sans-serif';
  const fontSize = 27;
  const tokens = String(text || '').split(/\s+/).filter(Boolean);

  // Agrupa linhas e detecta a expressão "{days} dias" para destaque em laranja
  const targetToken = `${days}`;
  const styledWords = tokens.map((word, idx) => {
    const prev = tokens[idx - 1]?.toLowerCase() || '';
    const next = tokens[idx + 1]?.toLowerCase() || '';
    const isNumberDays =
      (word === targetToken && next.startsWith('dias')) ||
      (word.toLowerCase().startsWith('dias') && prev === targetToken);
    return { word, highlight: isNumberDays };
  });

  const lines: Array<Array<{ word: string; highlight: boolean }>> = [];
  let currentLine: Array<{ word: string; highlight: boolean }> = [];
  let currentWidth = 0;

  ctx.font = `700 ${fontSize}px ${family}`;
  const spaceW = ctx.measureText(' ').width;

  for (const item of styledWords) {
    const w = ctx.measureText(item.word).width;
    const needed = currentLine.length > 0 ? spaceW + w : w;
    if (currentWidth + needed <= maxWidth) {
      currentLine.push(item);
      currentWidth += needed;
    } else {
      if (currentLine.length > 0) lines.push(currentLine);
      currentLine = [item];
      currentWidth = w;
    }
  }
  if (currentLine.length > 0) lines.push(currentLine);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  lines.forEach((line, lineIdx) => {
    const lineTextWidth =
      line.reduce((acc, item) => acc + ctx.measureText(item.word).width, 0) +
      Math.max(0, line.length - 1) * spaceW;

    let cursorX = x + Math.max(0, (maxWidth - lineTextWidth) / 2);
    const cursorY = y + lineIdx * lineHeight;

    line.forEach((item) => {
      ctx.font = `${item.highlight ? '900' : '700'} ${fontSize}px ${family}`;
      ctx.fillStyle = item.highlight ? COLORS.orange : COLORS.textDark;
      ctx.fillText(item.word, cursorX, cursorY);
      cursorX += ctx.measureText(item.word).width + spaceW;
    });
  });

  return lines.length * lineHeight;
}

/**
 * Gera a arte comercial PNG de Orçamento Rápido 100% localmente no navegador via Canvas 2D
 * seguindo o modelo visual da Ticcell Assistência Técnica, sem IA e sem custos internos.
 */
export async function generateQuickQuotePng(
  payload: QuickQuoteClientPayload
): Promise<GeneratedQuickQuotePng> {
  try {
    if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
      await (document as any).fonts.ready;
    }
  } catch {
    // Segue com fontes padrão caso document.fonts não esteja pronto
  }

  const loadedLogo = payload.useStoreLogo
    ? await loadImageElement(payload.storeLogoUrl)
    : null;

  const fontSans = '"Plus Jakarta Sans", "DM Sans", system-ui, -apple-system, sans-serif';

  // Pré-cálculo da altura para garantir que textos longos nunca sejam cortados
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = CANVAS_WIDTH;
  measureCanvas.height = 100;
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Não foi possível inicializar o gerador de imagem.');
  }

  const serviceTitle = (payload.serviceTitle || 'Serviço Técnico').trim();
  const deviceModel = (payload.deviceModel || 'Aparelho').trim();
  const partType = (payload.partType || '').trim();
  const customerName = (payload.customerName || '').trim();
  const paymentCondition = (payload.paymentCondition || 'À vista').trim();
  const warranty = payload.warranty;

  // Medição coluna direita do hero
  const rightX = 450;
  const rightMaxW = CANVAS_WIDTH - rightX - 42;

  const serviceFontSize = fitTextFontSize(mCtx, serviceTitle, rightMaxW, 58, 36, '900');
  mCtx.font = `900 ${serviceFontSize}px ${fontSans}`;
  const serviceLines = wrapLines(mCtx, serviceTitle, rightMaxW, 2);

  const deviceFontSize = fitTextFontSize(mCtx, deviceModel, rightMaxW, 40, 26, '800');
  mCtx.font = `800 ${deviceFontSize}px ${fontSans}`;
  const deviceLines = wrapLines(mCtx, deviceModel, rightMaxW, 2);

  mCtx.font = `800 24px ${fontSans}`;
  const partLines = partType ? wrapLines(mCtx, partType, Math.min(430, rightMaxW - 50), 2) : [];

  mCtx.font = `700 22px ${fontSans}`;
  const customerLines = customerName
    ? wrapLines(mCtx, `Cliente: ${customerName}`, rightMaxW - 24, 2)
    : [];

  // Medição dos itens de garantia
  const colContentMaxW = 395;
  mCtx.font = `700 22px ${fontSans}`;
  const coveredWrapped = (warranty.coveredItems || []).slice(0, 6).map((item) =>
    wrapLines(mCtx, item, colContentMaxW, 2)
  );
  const excludedWrapped = (warranty.excludedItems || []).slice(0, 6).map((item) =>
    wrapLines(mCtx, item, colContentMaxW, 2)
  );

  const maxCoveredLines = coveredWrapped.reduce((sum, l) => sum + Math.max(1, l.length) * 32 + 12, 0);
  const maxExcludedLines = excludedWrapped.reduce((sum, l) => sum + Math.max(1, l.length) * 32 + 12, 0);
  const coverageBodyHeight = Math.max(210, Math.max(maxCoveredLines, maxExcludedLines) + 26);

  const extraHeroHeight =
    (customerLines.length > 0 ? customerLines.length * 28 + 16 : 0) +
    Math.max(0, serviceLines.length - 1) * 52 +
    Math.max(0, deviceLines.length - 1) * 40 +
    Math.max(0, partLines.length - 1) * 28;

  const warrantyBoxTop = Math.max(826, 775 + extraHeroHeight);
  const warrantyBoxHeight = 236;
  const coverageTop = warrantyBoxTop + warrantyBoxHeight + 34;
  const coverageCardHeight = 62 + coverageBodyHeight;
  const footerTop = Math.max(1408, coverageTop + coverageCardHeight + 28);
  const totalHeight = Math.max(BASE_HEIGHT, footerTop + 212);

  const canvas = document.createElement('canvas');
  canvas.width = CANVAS_WIDTH;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Falha ao inicializar contexto Canvas 2D.');
  }

  // 1. FUNDO CLARO COM FACETAS SUTIS
  const bgGrad = ctx.createLinearGradient(0, 0, 0, totalHeight);
  bgGrad.addColorStop(0, COLORS.bgTop);
  bgGrad.addColorStop(0.5, '#FFFFFF');
  bgGrad.addColorStop(1, COLORS.bgBottom);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, CANVAS_WIDTH, totalHeight);

  // Facetas sutis geométricas no fundo branco
  ctx.save();
  ctx.fillStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.beginPath();
  ctx.moveTo(0, 320);
  ctx.lineTo(420, 480);
  ctx.lineTo(0, 740);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(CANVAS_WIDTH, 420);
  ctx.lineTo(660, 680);
  ctx.lineTo(CANVAS_WIDTH, 960);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 2. HEADER SUPERIOR PRETO CURVO COM BORDA LARANJA
  ctx.save();
  // Faixa laranja curva logo abaixo do topo preto
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(CANVAS_WIDTH, 0);
  ctx.lineTo(CANVAS_WIDTH, 250);
  ctx.quadraticCurveTo(CANVAS_WIDTH * 0.5, 304, 0, 254);
  ctx.closePath();
  const headerOrangeGrad = ctx.createLinearGradient(0, 230, CANVAS_WIDTH, 290);
  headerOrangeGrad.addColorStop(0, '#FF5A00');
  headerOrangeGrad.addColorStop(0.5, '#FF851B');
  headerOrangeGrad.addColorStop(1, '#FF5A00');
  ctx.fillStyle = headerOrangeGrad;
  ctx.fill();

  // Corpo preto curvo principal
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(CANVAS_WIDTH, 0);
  ctx.lineTo(CANVAS_WIDTH, 236);
  ctx.quadraticCurveTo(CANVAS_WIDTH * 0.5, 290, 0, 240);
  ctx.closePath();
  ctx.fillStyle = COLORS.black;
  ctx.fill();

  // Brilhos geométricos sutis dentro do cabeçalho preto
  ctx.save();
  ctx.clip();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.035)';
  ctx.beginPath();
  ctx.moveTo(180, 0);
  ctx.lineTo(420, 0);
  ctx.lineTo(290, 290);
  ctx.lineTo(80, 290);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(560, 0);
  ctx.lineTo(790, 0);
  ctx.lineTo(660, 290);
  ctx.lineTo(450, 290);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.restore();

  // Emblema / Logo à esquerda do cabeçalho
  if (loadedLogo) {
    ctx.save();
    drawRoundRectPath(ctx, 42, 42, 168, 168, 28);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = COLORS.orange;
    ctx.stroke();
    ctx.clip();
    const scale = Math.min(156 / loadedLogo.width, 156 / loadedLogo.height);
    const dw = loadedLogo.width * scale;
    const dh = loadedLogo.height * scale;
    ctx.drawImage(loadedLogo, 42 + (168 - dw) / 2, 42 + (168 - dh) / 2, dw, dh);
    ctx.restore();
  } else {
    drawTiccellVectorEmblem(ctx, 134, 128);
  }

  // Nome da marca e slogan no cabeçalho
  const brandTitle = resolveDisplayBrandTitle(payload);
  drawSplitBrandWordmark(ctx, brandTitle, 240, 118, 420, 82, COLORS.white, COLORS.orangeBright);

  ctx.save();
  ctx.textAlign = 'left';
  ctx.fillStyle = COLORS.white;
  ctx.font = `italic 800 34px ${fontSans}`;
  ctx.fillText('Assistência Técnica', 242, 164);

  const tagline = (warranty.headerTagline || 'Seu celular em boas mãos!').trim();
  ctx.font = `italic 600 28px ${fontSans}`;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillText(tagline, 242, 210);
  const tagWidth = Math.min(390, ctx.measureText(tagline).width + 10);

  // Traço laranja estilo pincel abaixo do slogan
  ctx.strokeStyle = COLORS.orange;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(240, 226);
  ctx.quadraticCurveTo(240 + tagWidth * 0.45, 218, 240 + tagWidth, 223);
  ctx.stroke();
  ctx.restore();

  // Divisor vertical laranja no cabeçalho
  ctx.fillStyle = COLORS.orange;
  ctx.fillRect(682, 34, 3, 194);

  // Lista de 4 serviços no lado direito do cabeçalho
  const headerServices = (warranty.headerServices || []).slice(0, 4);
  headerServices.forEach((srv, idx) => {
    const sy = 56 + idx * 49;
    drawCheckBadge(ctx, 728, sy, 15, COLORS.orange);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.white;
    ctx.font = `italic 700 23px ${fontSans}`;
    const trimmed = srv.length > 22 ? `${srv.slice(0, 20)}...` : srv;
    ctx.fillText(trimmed, 756, sy + 1);
    ctx.restore();
  });

  // 3. ÁREA HERO CENTRAL: APARELHO À ESQUERDA + OFERTA À DIREITA
  drawSmartphoneIllustration(ctx, 32, 302, 396, 476);

  let cursorY = 304;

  // Pill "Orçamento Rápido"
  ctx.save();
  const pillW = 576;
  const pillH = 68;
  drawRoundRectPath(ctx, rightX, cursorY, pillW, pillH, 34);
  const pillGrad = ctx.createLinearGradient(rightX, cursorY, rightX + pillW, cursorY);
  pillGrad.addColorStop(0, '#FF6000');
  pillGrad.addColorStop(1, '#FF8C1A');
  ctx.fillStyle = pillGrad;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `italic 900 40px ${fontSans}`;
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(12, 13, 16, 0.72)';
  ctx.strokeText('Orçamento Rápido', rightX + pillW / 2, cursorY + pillH / 2 + 2);
  ctx.fillStyle = COLORS.white;
  ctx.fillText('Orçamento Rápido', rightX + pillW / 2, cursorY + pillH / 2 + 2);
  ctx.restore();

  cursorY += pillH + 20;

  // Nome do Cliente (quando informado)
  if (customerLines.length > 0) {
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = `800 22px ${fontSans}`;
    customerLines.forEach((line, idx) => {
      if (idx === 0 && line.startsWith('Cliente:')) {
        const prefix = 'Cliente: ';
        ctx.fillStyle = COLORS.orangeDeep;
        ctx.fillText(prefix, rightX + 4, cursorY);
        const pw = ctx.measureText(prefix).width;
        ctx.fillStyle = COLORS.textDark;
        ctx.fillText(line.slice(prefix.length), rightX + 4 + pw, cursorY);
      } else {
        ctx.fillStyle = COLORS.textDark;
        ctx.fillText(line, rightX + 4, cursorY);
      }
      cursorY += 28;
    });
    ctx.restore();
    cursorY += 10;
  }

  // Nome do Serviço em destaque
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = COLORS.black;
  ctx.font = `900 ${serviceFontSize}px ${fontSans}`;
  serviceLines.forEach((line) => {
    ctx.fillText(line, rightX + 2, cursorY);
    cursorY += serviceFontSize + 4;
  });
  ctx.restore();

  cursorY += 4;

  // Modelo do Aparelho
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = COLORS.textDark;
  ctx.font = `800 ${deviceFontSize}px ${fontSans}`;
  deviceLines.forEach((line) => {
    ctx.fillText(line, rightX + 2, cursorY);
    cursorY += deviceFontSize + 4;
  });
  ctx.restore();

  cursorY += 14;

  // Tipo de Peça (pill cinza-lavanda suave)
  if (partLines.length > 0) {
    const partBoxH = Math.max(76, partLines.length * 30 + 24);
    const partBoxW = Math.min(445, rightMaxW - 24);
    const partBoxX = rightX + 44;

    ctx.save();
    drawRoundRectPath(ctx, partBoxX, cursorY, partBoxW, partBoxH, 20);
    ctx.fillStyle = COLORS.partPillBg;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.textDark;
    ctx.font = `italic 800 24px ${fontSans}`;
    const totalTextH = partLines.length * 30;
    const startTextY = cursorY + (partBoxH - totalTextH) / 2 + 15;
    partLines.forEach((line, idx) => {
      ctx.fillText(line, partBoxX + partBoxW / 2, startTextY + idx * 30);
    });
    ctx.restore();

    cursorY += partBoxH + 20;
  } else {
    cursorY += 12;
  }

  // Raios de destaque laranja no canto superior direito do preço
  ctx.save();
  ctx.strokeStyle = COLORS.orange;
  ctx.lineWidth = 7;
  ctx.lineCap = 'round';
  const rayX = rightX + 510;
  const rayY = cursorY - 2;
  ctx.beginPath();
  ctx.moveTo(rayX - 24, rayY - 10);
  ctx.lineTo(rayX - 30, rayY - 34);
  ctx.moveTo(rayX + 2, rayY - 14);
  ctx.lineTo(rayX + 16, rayY - 40);
  ctx.moveTo(rayX + 22, rayY + 2);
  ctx.lineTo(rayX + 48, rayY - 10);
  ctx.stroke();
  ctx.restore();

  // Faixa de Preço em Pincelada Laranja
  const priceText = formatCurrency(Math.max(0, Number(payload.finalPrice || 0)));
  const bannerW = 544;
  const bannerH = 128;
  const bannerX = rightX + 20;
  const bannerY = cursorY + 12;

  drawBrushStrokeBanner(ctx, bannerX, bannerY, bannerW, bannerH, '#FF5D00', '#FF8A18', -0.045);

  // Texto R$ Valor em branco com contorno preto forte
  ctx.save();
  ctx.translate(bannerX + bannerW / 2, bannerY + bannerH / 2 + 4);
  ctx.rotate(-0.045);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const priceNum = priceText.replace(/^R\$\s*/, '');
  const prefix = 'R$ ';
  const priceFont = fitTextFontSize(ctx, priceText, bannerW - 56, 86, 52, '900', true);
  const prefixFont = Math.round(priceFont * 0.62);

  ctx.font = `italic 900 ${prefixFont}px ${fontSans}`;
  const pw = ctx.measureText(prefix).width;
  ctx.font = `italic 900 ${priceFont}px ${fontSans}`;
  const nw = ctx.measureText(priceNum).width;
  const totalPriceW = pw + nw;
  const startPriceX = -totalPriceW / 2;

  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';

  // Sombra + contorno R$
  ctx.font = `italic 900 ${prefixFont}px ${fontSans}`;
  ctx.lineWidth = 10;
  ctx.strokeStyle = COLORS.black;
  ctx.strokeText(prefix, startPriceX, 4);
  ctx.fillStyle = COLORS.white;
  ctx.fillText(prefix, startPriceX, 4);

  // Sombra + contorno valor
  ctx.font = `italic 900 ${priceFont}px ${fontSans}`;
  ctx.lineWidth = 12;
  ctx.strokeStyle = COLORS.black;
  ctx.strokeText(priceNum, startPriceX + pw, 4);
  ctx.fillStyle = COLORS.white;
  ctx.fillText(priceNum, startPriceX + pw, 4);
  ctx.restore();

  // Faixa preta inferior com condição de pagamento em amarelo ouro
  const payBannerW = 356;
  const payBannerH = 62;
  const payBannerX = rightX + 168;
  const payBannerY = bannerY + bannerH - 18;
  drawBrushStrokeBanner(ctx, payBannerX, payBannerY, payBannerW, payBannerH, '#16181D', '#090A0D', -0.045);

  ctx.save();
  ctx.translate(payBannerX + payBannerW / 2, payBannerY + payBannerH / 2 + 2);
  ctx.rotate(-0.045);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const payFont = fitTextFontSize(ctx, paymentCondition, payBannerW - 44, 38, 22, '900', true);
  ctx.font = `italic 900 ${payFont}px ${fontSans}`;
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(paymentCondition, 0, 0);
  ctx.restore();

  // 4. SEÇÃO DE GARANTIA DE 90 DIAS
  const wBoxX = 52;
  const wBoxW = CANVAS_WIDTH - 104;

  ctx.save();
  drawRoundRectPath(ctx, wBoxX, warrantyBoxTop, wBoxW, warrantyBoxHeight, 24);
  ctx.fillStyle = '#F3F5F8';
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = COLORS.orange;
  ctx.stroke();

  // Barra escura interna do título da garantia
  drawRoundRectPath(ctx, wBoxX + 124, warrantyBoxTop + 14, wBoxW - 140, 68, 16);
  ctx.fillStyle = COLORS.black;
  ctx.fill();

  // Título "Garantia de 90 Dias"
  const days = Number(warranty.warrantyDays) > 0 ? Math.floor(warranty.warrantyDays) : 90;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const warrantyPrefix = 'Garantia de ';
  const warrantyDaysText = `${days} Dias`;
  ctx.font = `italic 900 42px ${fontSans}`;
  const gX = wBoxX + 210;
  const gY = warrantyBoxTop + 49;
  ctx.fillStyle = COLORS.white;
  ctx.fillText(warrantyPrefix, gX, gY);
  const gPrefixW = ctx.measureText(warrantyPrefix).width;
  ctx.fillStyle = COLORS.gold;
  ctx.fillText(warrantyDaysText, gX + gPrefixW, gY);

  // Corpo descritivo da garantia
  drawHighlightedWarrantyParagraph(
    ctx,
    warranty.description,
    days,
    wBoxX + 190,
    warrantyBoxTop + 132,
    wBoxW - 220,
    40
  );
  ctx.restore();

  // Escudo laranja/preto com check sobreposto à esquerda
  drawShieldCheckIcon(ctx, wBoxX + 54, warrantyBoxTop + 114, 92);

  // 5. DUAS COLUNAS: O QUE COBRE? x O QUE NÃO COBRE?
  const colGap = 44;
  const colW = (CANVAS_WIDTH - 104 - colGap) / 2;
  const leftColX = 52;
  const rightColX = leftColX + colW + colGap;

  // Divisor laranja central vertical entre as colunas
  ctx.fillStyle = COLORS.orange;
  ctx.fillRect(CANVAS_WIDTH / 2 - 1.5, coverageTop + 10, 3, coverageCardHeight - 20);

  // Cartão Esquerdo: O que cobre?
  drawRoundRectPath(ctx, leftColX, coverageTop + 18, colW, coverageCardHeight - 18, 22);
  ctx.fillStyle = COLORS.cardSoft;
  ctx.fill();

  drawRoundRectPath(ctx, leftColX + 18, coverageTop, colW - 36, 56, 28);
  ctx.fillStyle = COLORS.black;
  ctx.fill();
  drawCheckBadge(ctx, leftColX + 38, coverageTop + 28, 25, COLORS.greenBright, COLORS.white);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.white;
  ctx.font = `italic 800 29px ${fontSans}`;
  ctx.fillText('O que cobre?', leftColX + colW / 2 + 18, coverageTop + 29);
  ctx.restore();

  let itemY = coverageTop + 94;
  coveredWrapped.forEach((lines) => {
    drawCheckBadge(ctx, leftColX + 36, itemY - 7, 15, COLORS.green);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.textDark;
    ctx.font = `700 22px ${fontSans}`;
    lines.forEach((line, lIdx) => {
      ctx.fillText(line, leftColX + 66, itemY - 6 + lIdx * 30);
    });
    ctx.restore();
    itemY += Math.max(1, lines.length) * 32 + 14;
  });

  // Cartão Direito: O que não cobre?
  drawRoundRectPath(ctx, rightColX, coverageTop + 18, colW, coverageCardHeight - 18, 22);
  ctx.fillStyle = COLORS.cardSoft;
  ctx.fill();

  drawRoundRectPath(ctx, rightColX + 18, coverageTop, colW - 36, 56, 28);
  ctx.fillStyle = COLORS.black;
  ctx.fill();
  drawCrossBadge(ctx, rightColX + 38, coverageTop + 28, 25, COLORS.redBright, COLORS.white);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = COLORS.white;
  ctx.font = `italic 800 29px ${fontSans}`;
  ctx.fillText('O que não cobre?', rightColX + colW / 2 + 22, coverageTop + 29);
  ctx.restore();

  let exY = coverageTop + 94;
  excludedWrapped.forEach((lines) => {
    drawCrossBadge(ctx, rightColX + 36, exY - 7, 15, COLORS.red);
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = COLORS.textDark;
    ctx.font = `700 22px ${fontSans}`;
    lines.forEach((line, lIdx) => {
      ctx.fillText(line, rightColX + 66, exY - 6 + lIdx * 30);
    });
    ctx.restore();
    exY += Math.max(1, lines.length) * 32 + 14;
  });

  // 6. RODAPÉ COMERCIAL CURVO PRETO + LARANJA
  ctx.save();
  // Faixa curva laranja superior do rodapé
  ctx.beginPath();
  ctx.moveTo(0, footerTop + 22);
  ctx.quadraticCurveTo(CANVAS_WIDTH * 0.5, footerTop - 32, CANVAS_WIDTH, footerTop + 18);
  ctx.lineTo(CANVAS_WIDTH, totalHeight);
  ctx.lineTo(0, totalHeight);
  ctx.closePath();
  ctx.fillStyle = COLORS.orange;
  ctx.fill();

  // Corpo preto do rodapé
  ctx.beginPath();
  ctx.moveTo(0, footerTop + 34);
  ctx.quadraticCurveTo(CANVAS_WIDTH * 0.5, footerTop - 18, CANVAS_WIDTH, footerTop + 30);
  ctx.lineTo(CANVAS_WIDTH, totalHeight);
  ctx.lineTo(0, totalHeight);
  ctx.closePath();
  ctx.fillStyle = COLORS.black;
  ctx.fill();
  ctx.restore();

  const footerMidY = footerTop + 122;

  // Pilar 1: Serviço Rápido
  drawStopwatchSpeedIcon(ctx, 108, footerMidY - 2, 34);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.white;
  ctx.font = `italic 800 32px ${fontSans}`;
  ctx.fillText('Serviço', 166, footerMidY - 4);
  ctx.fillText('Rápido', 166, footerMidY + 34);
  ctx.restore();

  // Divisor laranja 1
  ctx.fillStyle = COLORS.orange;
  ctx.fillRect(344, footerTop + 62, 3, 120);

  // Pilar 2: Qualidade e Confiança
  drawQualityRibbonIcon(ctx, 408, footerMidY - 6, 32);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = COLORS.white;
  ctx.font = `italic 800 28px ${fontSans}`;
  ctx.fillText('Qualidade', 466, footerMidY - 4);
  ctx.fillText('e Confiança', 466, footerMidY + 32);
  ctx.restore();

  // Divisor laranja 2
  ctx.save();
  ctx.translate(672, footerTop + 115);
  ctx.rotate(0.14);
  ctx.fillStyle = COLORS.orange;
  ctx.fillRect(-1.5, -58, 3, 116);
  ctx.restore();

  // Pilar 3: Assinatura comercial da marca
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  const footerBrandSize = fitTextFontSize(ctx, brandTitle, 320, 60, 32, '900', true);
  ctx.font = `italic 900 ${footerBrandSize}px ${fontSans}`;
  ctx.fillStyle = '#F59E0B';
  ctx.fillText(brandTitle, 868, footerMidY + 2);

  // Swoosh laranja sob a assinatura
  ctx.strokeStyle = COLORS.orange;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(744, footerMidY + 18);
  ctx.quadraticCurveTo(868, footerMidY + 6, 988, footerMidY + 15);
  ctx.stroke();

  const footerSig = (warranty.footerSignature || 'Sempre com você!').trim();
  ctx.font = `italic 600 28px ${fontSans}`;
  ctx.fillStyle = COLORS.white;
  ctx.fillText(footerSig, 868, footerMidY + 52);

  if (payload.storePhone && payload.storePhone.trim()) {
    ctx.font = `600 17px ${fontSans}`;
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillText(payload.storePhone.trim(), 868, totalHeight - 16);
  }
  ctx.restore();

  // Exporta PNG em alta resolução
  const dataUrl = canvas.toDataURL('image/png');
  const blob: Blob = await new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Falha ao gerar arquivo PNG do orçamento.'));
      },
      'image/png'
    );
  });

  const slugDevice = deviceModel
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
    .slice(0, 28) || 'aparelho';

  const slugClient = customerName
    ? '_' +
      customerName
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .toLowerCase()
        .slice(0, 22)
    : '';

  const fileName = `orcamento_${slugDevice}${slugClient}.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  return {
    dataUrl,
    blob,
    file,
    fileName,
    sizeBytes: blob.size,
    width: CANVAS_WIDTH,
    height: totalHeight,
  };
}

export function triggerQuickQuoteDownload(image: GeneratedQuickQuotePng): void {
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

/**
 * Monta mensagem comercial limpa para envio junto ao orçamento.
 * Garante estritamente que apenas valor final e termos comerciais estejam presentes.
 */
export function buildQuickQuoteWhatsAppMessage(payload: QuickQuoteClientPayload): string {
  const store = resolveDisplayBrandTitle(payload);
  const customer = payload.customerName.trim() || 'Cliente';
  const lines = [
    `Olá, *${customer}*! 👋`,
    `Segue o seu *Orçamento Rápido* na *${store}*:`,
    ``,
    `📱 *Aparelho:* ${payload.deviceModel}`,
    `🔧 *Serviço:* ${payload.serviceTitle}`,
  ];
  if (payload.partType.trim()) {
    lines.push(`🧩 *Peça:* ${payload.partType.trim()}`);
  }
  lines.push(
    `💰 *Valor:* ${formatCurrency(payload.finalPrice)} (${payload.paymentCondition || 'À vista'})`,
    `🛡️ *Garantia:* ${payload.warranty.warrantyDays || 90} dias`,
    ``,
    `Qualquer dúvida ou para agendar o reparo, estou à disposição!`
  );
  return lines.join('\n');
}

function normalizeWhatsAppPhone(phone?: string): string {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  if (digits.length <= 11 && !digits.startsWith('55')) return `55${digits}`;
  return digits;
}

async function copyPngToClipboard(blob: Blob): Promise<boolean> {
  try {
    if (!navigator.clipboard || !(window as any).ClipboardItem) return false;
    await navigator.clipboard.write([new (window as any).ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

export async function shareQuickQuotePng(
  payload: QuickQuoteClientPayload,
  image: GeneratedQuickQuotePng
): Promise<{
  mode: 'android_bridge' | 'web_share' | 'download_whatsapp';
  copiedToClipboard: boolean;
  waUrl: string;
}> {
  const message = buildQuickQuoteWhatsAppMessage(payload);
  const phone = normalizeWhatsAppPhone(payload.customerPhone);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  // 1. APK Android nativo (compartilhamento direto de arquivo PNG)
  const androidBridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
  if (androidBridge?.shareFile) {
    const base64 = image.dataUrl.split(',')[1] || '';
    androidBridge.shareFile(base64, image.fileName, 'image/png');
    return { mode: 'android_bridge', copiedToClipboard: false, waUrl };
  }

  // 2. Web Share API nativa com arquivo PNG (celulares Android/iOS modernos)
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof File !== 'undefined'
  ) {
    try {
      const shareData: ShareData = {
        files: [image.file],
        title: `Orçamento - ${payload.deviceModel}`,
        text: message,
      };
      if (typeof navigator.canShare !== 'function' || navigator.canShare(shareData)) {
        await navigator.share(shareData);
        return { mode: 'web_share', copiedToClipboard: false, waUrl };
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { mode: 'web_share', copiedToClipboard: false, waUrl };
      }
    }
  }

  // 3. Fallback universal Desktop/Web: copia PNG para área de transferência, baixa PNG e abre WhatsApp
  const copiedToClipboard = await copyPngToClipboard(image.blob);
  triggerQuickQuoteDownload(image);

  try {
    window.open(waUrl, '_blank', 'noopener,noreferrer');
  } catch {
    // Usuário pode abrir pelo link de fallback exibido na tela
  }

  return { mode: 'download_whatsapp', copiedToClipboard, waUrl };
}
