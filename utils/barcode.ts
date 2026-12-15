// Gerador de código de cartão de acesso do Fiscal de Vendas e codificador Code 128B em módulos SVG

const CODE128_PATTERNS: string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112'
];

export interface BarcodeModuleBar {
  x: number;
  width: number;
}

export interface EncodedCode128 {
  bars: BarcodeModuleBar[];
  totalWidth: number;
}

export function generateFiscalCardCode(): string {
  const randomDigits = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join('');
  return `799${randomDigits}`;
}

export function encodeCode128B(rawText: string): EncodedCode128 | null {
  const text = (rawText || '').trim();
  if (!text) return null;

  const values: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 32 || code > 126) return null;
    values.push(code - 32);
  }

  const startCode = 104; // Code 128 Set B
  let checksum = startCode;
  for (let i = 0; i < values.length; i++) {
    checksum += values[i] * (i + 1);
  }
  const checkDigit = checksum % 103;
  const stopCode = 106;

  const sequence = [startCode, ...values, checkDigit, stopCode];
  const quietZone = 10;
  let cursor = quietZone;
  const bars: BarcodeModuleBar[] = [];

  for (const sym of sequence) {
    const pattern = CODE128_PATTERNS[sym];
    if (!pattern) return null;
    for (let j = 0; j < pattern.length; j++) {
      const w = Number(pattern[j]);
      const isBar = j % 2 === 0;
      if (isBar) {
        bars.push({ x: cursor, width: w });
      }
      cursor += w;
    }
  }

  return {
    bars,
    totalWidth: cursor + quietZone
  };
}
