import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Copy, Check, ShieldCheck, ScanBarcode, Store } from 'lucide-react';
import { encodeCode128B } from '../utils/barcode';

interface FiscalAccessCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  employeeName: string;
  cardCode: string;
  storeName?: string;
  storeLogoUrl?: string | null;
}

export const FiscalAccessCardModal: React.FC<FiscalAccessCardModalProps> = ({
  isOpen,
  onClose,
  employeeName,
  cardCode,
  storeName,
  storeLogoUrl
}) => {
  const [copied, setCopied] = useState(false);

  const encoded = useMemo(() => encodeCode128B(cardCode), [cardCode]);

  if (!isOpen || typeof document === 'undefined') return null;

  const cleanCode = (cardCode || '').trim();

  const handleCopy = async () => {
    if (!cleanCode) return;
    try {
      await navigator.clipboard.writeText(cleanCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handlePrint = () => {
    if (!encoded) return;

    const rects = encoded.bars
      .map(b => `<rect x="${b.x}" y="0" width="${b.width}" height="64" fill="#0f172a" />`)
      .join('');

    const escapedName = (employeeName || 'Fiscal de Vendas').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const escapedStore = (storeName || 'Loja').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const escapedCode = cleanCode.replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const html = `
      <!doctype html>
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <title>Cartão de Acesso - ${escapedName}</title>
          <style>
            * { box-sizing: border-box; font-family: Arial, Helvetica, sans-serif; }
            body { margin: 0; padding: 24px; background: #ffffff; display: flex; justify-content: center; }
            .card {
              width: 340px;
              background: #ffffff;
              border: 2px solid #0f172a;
              border-radius: 18px;
              overflow: hidden;
            }
            .header {
              background: #065f46;
              color: #ffffff;
              padding: 16px 18px;
            }
            .store { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; opacity: 0.9; }
            .badge {
              display: inline-block;
              margin-top: 6px;
              padding: 3px 9px;
              border-radius: 999px;
              background: #10b981;
              color: #ffffff;
              font-size: 10px;
              font-weight: 900;
              text-transform: uppercase;
              letter-spacing: 0.08em;
            }
            .body { padding: 18px; text-align: center; }
            .name { font-size: 17px; font-weight: 900; color: #0f172a; text-transform: uppercase; margin: 0 0 4px; }
            .sub { font-size: 10px; color: #64748b; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 14px; }
            .barcode-box {
              background: #ffffff;
              border: 1px dashed #cbd5e1;
              border-radius: 12px;
              padding: 12px 10px 8px;
            }
            .code-text { font-family: monospace; font-size: 13px; font-weight: 800; color: #0f172a; letter-spacing: 0.14em; margin-top: 6px; }
            .footer { margin-top: 12px; font-size: 9px; color: #64748b; text-transform: uppercase; font-weight: 700; }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="header">
              <div class="store">${escapedStore}</div>
              <div class="badge">Cartão de Acesso • Fiscal de Vendas</div>
            </div>
            <div class="body">
              <p class="name">${escapedName}</p>
              <div class="sub">Autorização de Estoque & PDV</div>
              <div class="barcode-box">
                <svg viewBox="0 0 ${encoded.totalWidth} 64" width="100%" height="74" preserveAspectRatio="none">
                  <rect x="0" y="0" width="${encoded.totalWidth}" height="64" fill="#ffffff" />
                  ${rects}
                </svg>
                <div class="code-text">${escapedCode}</div>
              </div>
              <div class="footer">Uso exclusivo para validação e liberação no sistema</div>
            </div>
          </div>
        </body>
      </html>
    `;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      setTimeout(() => {
        try {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
        } catch {}
        setTimeout(() => {
          try {
            document.body.removeChild(iframe);
          } catch {}
        }, 1500);
      }, 150);
    } else {
      try {
        document.body.removeChild(iframe);
      } catch {}
    }
  };

  return createPortal(
    <div
      data-topmost-modal="true"
      style={{ zIndex: 999999 }}
      className="fixed inset-0 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="bg-white w-full max-w-sm rounded-[2rem] overflow-hidden shadow-2xl border border-slate-200 animate-in zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-br from-emerald-800 via-emerald-900 to-slate-950 text-white p-5 relative">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-4 p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            title="Fechar"
          >
            <X size={18} />
          </button>

          <div className="flex items-center gap-3 pr-10">
            {storeLogoUrl ? (
              <img
                src={storeLogoUrl}
                alt={storeName || 'Loja'}
                className="w-11 h-11 rounded-2xl object-cover bg-white border border-white/20 shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300 shrink-0">
                <Store size={20} />
              </div>
            )}
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-emerald-300 truncate">
                {storeName || 'Sistema de Gestão'}
              </p>
              <h3 className="text-sm font-black uppercase tracking-tight text-white">
                Cartão de Acesso Fiscal
              </h3>
            </div>
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[10px] font-black uppercase tracking-widest">
            <ShieldCheck size={13} />
            Fiscal de Vendas Autorizado
          </div>
        </div>

        <div className="p-6 text-center space-y-4">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Colaborador Responsável</p>
            <h4 className="text-lg font-black uppercase text-slate-900 tracking-tight mt-0.5">
              {employeeName || 'Fiscal de Vendas'}
            </h4>
          </div>

          <div className="bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-4 space-y-2.5">
            {encoded ? (
              <div className="bg-white rounded-xl p-3 border border-slate-100 shadow-xs">
                <svg
                  viewBox={`0 0 ${encoded.totalWidth} 64`}
                  className="w-full h-20"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={`Código de barras ${cleanCode}`}
                >
                  <rect x="0" y="0" width={encoded.totalWidth} height="64" fill="#ffffff" />
                  {encoded.bars.map((bar, idx) => (
                    <rect key={idx} x={bar.x} y={0} width={bar.width} height={64} fill="#0f172a" />
                  ))}
                </svg>
              </div>
            ) : (
              <div className="py-6 text-xs font-bold text-slate-400 flex flex-col items-center gap-2">
                <ScanBarcode size={24} />
                <span>Código incompatível para barras (use letras/números ASCII).</span>
              </div>
            )}
            <p className="font-mono text-sm font-black tracking-[0.2em] text-slate-800 select-all">
              {cleanCode || '---'}
            </p>
          </div>

          <p className="text-[10px] text-slate-500 font-bold uppercase leading-relaxed">
            Bipe ou aponte a câmera para este código para confirmar exclusões no estoque e liberações do sistema.
          </p>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCopy}
              className="py-3 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-black uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 transition-colors"
            >
              {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
              {copied ? 'Copiado!' : 'Copiar Código'}
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={!encoded}
              className="py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition-colors"
            >
              <Printer size={15} />
              Imprimir Cartão
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
