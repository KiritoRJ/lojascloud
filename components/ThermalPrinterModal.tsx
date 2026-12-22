import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bluetooth,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Loader2,
  Printer,
  Search,
  Settings2,
  Star,
  Unplug,
  Usb,
  X,
} from 'lucide-react';
import {
  connectSelectedDevice,
  connectWebSerial,
  detectTransports,
  disconnectPrinter,
  loadThermalPrinterConfig,
  openAndroidBluetoothSettings,
  PairedBluetoothDevice,
  printTestCoupon,
  printTestCouponViaRawBt,
  reconnectDefaultPrinter,
  saveDefaultPrinter,
  saveThermalPrinterConfig,
  searchBluetoothPrinters,
  subscribePrinterStatus,
  ThermalPrinterStatus,
} from '../utils/thermalPrinterService';
import { ThermalEncoding, ThermalPrinterConfig } from '../utils/escPosBuilder';

interface ThermalPrinterModalProps {
  isOpen: boolean;
  onClose: () => void;
  storeName?: string;
  onPaperSizeChange?: (size: 58 | 80) => void;
}

export const ThermalPrinterModal: React.FC<ThermalPrinterModalProps> = ({
  isOpen,
  onClose,
  storeName,
  onPaperSizeChange,
}) => {
  const [config, setConfig] = useState<ThermalPrinterConfig>(() => loadThermalPrinterConfig());
  const [status, setStatus] = useState<ThermalPrinterStatus>({ connected: false, transport: null });
  const [foundDevices, setFoundDevices] = useState<PairedBluetoothDevice[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [connectingAddr, setConnectingAddr] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);
  const [blockedByPolicy, setBlockedByPolicy] = useState(false);
  const [needsAndroidPairing, setNeedsAndroidPairing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const transports = detectTransports();
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  useEffect(() => {
    if (!isOpen) return;
    setConfig(loadThermalPrinterConfig());
    setFeedback(null);
    setHasSearched(false);
    setBlockedByPolicy(detectTransports().webBluetoothBlockedByPolicy);
    setNeedsAndroidPairing(false);
    setCopiedUrl(false);
    const unsub = subscribePrinterStatus((next) => setStatus(next));
    return () => unsub();
  }, [isOpen]);

  if (!isOpen) return null;

  const updateCfg = (patch: Partial<ThermalPrinterConfig>) => {
    const next = saveThermalPrinterConfig(patch);
    setConfig(next);
    if (patch.paperWidthMm && onPaperSizeChange) {
      onPaperSizeChange(patch.paperWidthMm);
    }
  };

  const handleSearchPrinters = async () => {
    setIsSearching(true);
    setFeedback(null);
    setBlockedByPolicy(false);
    setNeedsAndroidPairing(false);
    try {
      const res = await searchBluetoothPrinters();
      setHasSearched(true);
      setFoundDevices(res.devices);
      if (res.blockedByPolicy) {
        setBlockedByPolicy(true);
        if (res.message) {
          setFeedback({ type: 'info', text: res.message });
        }
        return;
      }
      if (res.needsAndroidPairing) {
        setNeedsAndroidPairing(true);
        if (res.message) {
          setFeedback({ type: 'info', text: res.message });
        }
        return;
      }
      if (res.connectedDevice?.connected) {
        setStatus(res.connectedDevice);
        setFeedback({
          type: 'success',
          text: `Conectada em ${res.connectedDevice.deviceName || config.deviceName}!`,
        });
        return;
      }
      if (res.cancelled) {
        return;
      }
      if (res.message) {
        setFeedback({ type: res.devices.length > 0 ? 'info' : 'info', text: res.message });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível buscar impressoras agora.',
      });
    } finally {
      setIsSearching(false);
    }
  };

  const handleConnectDevice = async (dev: PairedBluetoothDevice) => {
    setConnectingAddr(dev.address);
    setFeedback(null);
    try {
      const nextStatus = await connectSelectedDevice(dev);
      setStatus(nextStatus);
      setFeedback({
        type: 'success',
        text: `Conectada em ${nextStatus.deviceName || dev.name}! Pronto para imprimir.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || `Não foi possível conectar em ${dev.name}.`,
      });
    } finally {
      setConnectingAddr(null);
    }
  };

  const handleSaveDefault = (dev?: PairedBluetoothDevice) => {
    const name = dev?.name || status.deviceName || config.deviceName;
    const address = dev?.address || status.deviceAddress || name;
    const transport = dev?.transport || (status.transport ?? undefined);
    const next = saveDefaultPrinter({ name, address, transport });
    setConfig(next);
    setFeedback({
      type: 'success',
      text: `${name} salva como impressora padrão.`,
    });
  };

  const handleReconnectDefault = async () => {
    setIsSearching(true);
    setFeedback(null);
    try {
      const next = await reconnectDefaultPrinter();
      setStatus(next);
      setFeedback({
        type: 'success',
        text: `Reconectada em ${next.deviceName || config.defaultPrinterName}!`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível reconectar à impressora padrão.',
      });
    } finally {
      setIsSearching(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectPrinter();
    setFeedback({ type: 'info', text: 'Impressora desconectada.' });
  };

  const handleTestPrint = async () => {
    setIsTesting(true);
    setFeedback(null);
    try {
      const res = await printTestCoupon(storeName);
      setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Conecte a impressora antes de imprimir o teste.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleConnectUsb = async () => {
    setIsSearching(true);
    setFeedback(null);
    try {
      const next = await connectWebSerial();
      setStatus(next);
      setFeedback({ type: 'success', text: `Conectada via USB/COM!` });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível conectar via USB/COM.',
      });
    } finally {
      setIsSearching(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      setFeedback({ type: 'info', text: `Copie este endereço: ${currentUrl}` });
    }
  };

  const handleRawBtTest = () => {
    const ok = printTestCouponViaRawBt(storeName);
    setFeedback(
      ok
        ? { type: 'info', text: 'Enviado para o app RawBT. Confirme a impressão no celular.' }
        : { type: 'error', text: 'Não foi possível abrir o RawBT.' }
    );
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* CABEÇALHO SIMPLES */}
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-blue-600/25 border border-blue-400/30 flex items-center justify-center shrink-0">
              <Bluetooth size={20} className="text-blue-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black uppercase tracking-wide truncate">
                Impressora Bluetooth
              </h3>
              <p className="text-[11px] text-slate-300 font-medium truncate">
                {config.model} · {config.deviceName} · {config.paperWidthMm}mm
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
            title="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        {/* CORPO ENXUTO E INTUITIVO */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* STATUS ATUAL */}
          {status.connected ? (
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-3 h-3 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-black text-emerald-900 uppercase truncate">
                      {status.deviceName || config.deviceName}
                    </p>
                    <p className="text-[11px] font-semibold text-emerald-700">
                      Conectada e pronta para imprimir
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-[10px] font-black uppercase flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Unplug size={13} />
                  Sair
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleTestPrint}
                  disabled={isTesting}
                  className="col-span-2 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black uppercase flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all"
                >
                  {isTesting ? <Loader2 size={15} className="animate-spin" /> : <Printer size={15} />}
                  Imprimir Teste
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveDefault()}
                  className="py-3 px-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100/60 text-[10px] font-black uppercase flex items-center justify-center gap-1 cursor-pointer"
                  title="Salvar como impressora padrão"
                >
                  <Star size={13} className={config.defaultPrinterName ? 'text-amber-500 fill-amber-400' : ''} />
                  Padrão
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <button
                type="button"
                onClick={handleSearchPrinters}
                disabled={isSearching}
                className="w-full py-4 px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-black uppercase tracking-wide flex items-center justify-center gap-2.5 shadow-lg shadow-blue-600/25 active:scale-[0.98] transition-all cursor-pointer"
              >
                {isSearching ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    Buscando impressoras...
                  </>
                ) : (
                  <>
                    <Search size={18} />
                    Buscar Impressoras
                  </>
                )}
              </button>
              {config.defaultPrinterName && (
                <button
                  type="button"
                  onClick={handleReconnectDefault}
                  disabled={isSearching}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Star size={13} className="text-amber-500 fill-amber-400" />
                  Reconectar padrão ({config.defaultPrinterName})
                </button>
              )}
            </div>
          )}

          {/* FEEDBACK SIMPLES */}
          {feedback && !blockedByPolicy && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold flex items-start gap-2 border ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-blue-50 border-blue-200 text-blue-800'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
              ) : (
                <AlertCircle size={15} className="shrink-0 mt-0.5" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* AVISO QUANDO A PRÉ-VISUALIZAÇÃO BLOQUEIA BLUETOOTH */}
          {blockedByPolicy && !status.connected && (
            <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="text-xs font-black text-amber-900 uppercase">
                    Bluetooth bloqueado nesta pré-visualização
                  </p>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    O navegador impede buscar Bluetooth dentro da janela de preview. Abra o sistema em uma nova aba do Chrome ou Edge (ou no app Android) e toque em <b>Buscar Impressoras</b>.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={currentUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black uppercase flex items-center justify-center gap-1.5"
                >
                  <ExternalLink size={13} />
                  Abrir em nova aba
                </a>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="py-2.5 px-3 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-100/60 text-[11px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                  {copiedUrl ? 'Link copiado' : 'Copiar link'}
                </button>
              </div>
            </div>
          )}

          {/* BOTÃO DE PAREAR NO ANDROID SE A LISTA ESTIVER VAZIA */}
          {needsAndroidPairing && transports.androidBtSupported && (
            <button
              type="button"
              onClick={() => openAndroidBluetoothSettings()}
              className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black uppercase flex items-center justify-center gap-2 cursor-pointer"
            >
              <Bluetooth size={15} />
              Abrir Bluetooth do celular (PIN 0000 ou 1234)
            </button>
          )}

          {/* LISTA DE IMPRESSORAS ENCONTRADAS */}
          {!status.connected && foundDevices.length > 0 && (
            <div className="space-y-2">
              <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                Impressoras Bluetooth disponíveis
              </p>
              <div className="space-y-2 max-h-52 overflow-y-auto">
                {foundDevices.map((dev) => {
                  const isBusy = connectingAddr === dev.address;
                  return (
                    <button
                      key={dev.address}
                      type="button"
                      disabled={Boolean(connectingAddr)}
                      onClick={() => handleConnectDevice(dev)}
                      className={`w-full px-4 py-3 rounded-2xl border flex items-center justify-between gap-3 text-left transition-all cursor-pointer active:scale-[0.99] ${
                        dev.isPreferredMatch
                          ? 'bg-blue-50 border-blue-200 hover:bg-blue-100/70'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                            dev.isPreferredMatch
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          <Printer size={17} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-black text-slate-900 truncate flex items-center gap-1.5">
                            {dev.name}
                            {dev.isPreferredMatch && (
                              <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-black uppercase">
                                Sua
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] font-mono text-slate-500 truncate">
                            {dev.address}
                          </p>
                        </div>
                      </div>
                      <span className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-[10px] font-black uppercase flex items-center gap-1 shrink-0">
                        {isBusy ? <Loader2 size={12} className="animate-spin" /> : null}
                        {isBusy ? '...' : 'Conectar'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* MENSAGEM INICIAL LEVE */}
          {!status.connected && !hasSearched && !blockedByPolicy && (
            <p className="text-center text-xs text-slate-500 leading-relaxed px-2">
              Ligue a impressora <b>{config.deviceName}</b> e toque em <b>Buscar Impressoras</b> para encontrá-la e conectar.
            </p>
          )}

          {/* OUTRAS OPÇÕES RECOLHIDAS */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => setShowMore((v) => !v)}
              className="w-full px-4 py-3 bg-slate-50 flex items-center justify-between text-[11px] font-black uppercase text-slate-600 cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Settings2 size={14} />
                Outras opções e ajustes (58mm)
              </span>
              <ChevronDown
                size={15}
                className={`transition-transform ${showMore ? 'rotate-180' : ''}`}
              />
            </button>

            {showMore && (
              <div className="p-4 space-y-3 bg-white">
                <div className="grid grid-cols-2 gap-2">
                  {transports.webSerialSupported && (
                    <button
                      type="button"
                      onClick={handleConnectUsb}
                      className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Usb size={13} />
                      USB / COM (PC)
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRawBtTest}
                    className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ExternalLink size={13} />
                    RawBT (Android)
                  </button>
                  {transports.androidBtSupported && (
                    <button
                      type="button"
                      onClick={() => openAndroidBluetoothSettings()}
                      className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer col-span-2"
                    >
                      <Bluetooth size={13} />
                      Configurações Bluetooth do celular
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase">Bobina</label>
                    <select
                      value={config.paperWidthMm}
                      onChange={(e) =>
                        updateCfg({ paperWidthMm: Number(e.target.value) === 80 ? 80 : 58 })
                      }
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none"
                    >
                      <option value={58}>58 mm (32 col)</option>
                      <option value={80}>80 mm (48 col)</option>
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-slate-400 uppercase">Acentos</label>
                    <select
                      value={config.encoding}
                      onChange={(e) => updateCfg({ encoding: e.target.value as ThermalEncoding })}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none"
                    >
                      <option value="cp850">CP850 (Padrão)</option>
                      <option value="wpc1252">Windows-1252</option>
                      <option value="ascii">Sem acentos</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {[
                    { key: 'printQrCode', label: 'QR Code' },
                    { key: 'printSignature', label: 'Assinatura' },
                    { key: 'printChecklist', label: 'Checklist' },
                    { key: 'printDiagnostics', label: 'Testes' },
                    { key: 'printWarranty', label: 'Garantia' },
                    { key: 'autoFallbackToBrowser', label: 'Usar 58mm se offline' },
                  ].map((item) => {
                    const checked = Boolean((config as any)[item.key]);
                    return (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => updateCfg({ [item.key]: e.target.checked } as any)}
                          className="accent-blue-600 rounded"
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ThermalPrinterModal;
