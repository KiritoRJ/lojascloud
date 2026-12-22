import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bluetooth,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  Printer,
  RefreshCw,
  Search,
  Star,
  Trash2,
  Unplug,
  Usb,
} from 'lucide-react';
import { AppSettings } from '../types';
import { ThermalEncoding, ThermalPrinterConfig } from '../utils/escPosBuilder';
import {
  clearDefaultPrinter,
  connectSelectedDevice,
  connectWebSerial,
  detectTransports,
  disconnectPrinter,
  getBluetoothCompatibilityReport,
  listAndroidPairedPrinters,
  listPreviouslyPermittedBlePrinters,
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

interface PrintersSettingsViewProps {
  settings: AppSettings;
  onUpdatePrinterSize: (size: 58 | 80) => void;
  onBack: () => void;
}

export const PrintersSettingsView: React.FC<PrintersSettingsViewProps> = ({
  settings,
  onUpdatePrinterSize,
  onBack,
}) => {
  const [config, setConfig] = useState<ThermalPrinterConfig>(() => loadThermalPrinterConfig());
  const [status, setStatus] = useState<ThermalPrinterStatus>({ connected: false, transport: null });
  const [foundDevices, setFoundDevices] = useState<PairedBluetoothDevice[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [blockedByPolicy, setBlockedByPolicy] = useState(false);
  const [needsAndroidPairing, setNeedsAndroidPairing] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const transports = detectTransports();
  const compatibility = getBluetoothCompatibilityReport();
  const currentUrl = typeof window !== 'undefined' ? window.location.href : '';

  useEffect(() => {
    const cfg = loadThermalPrinterConfig();
    setConfig(cfg);
    setBlockedByPolicy(detectTransports().webBluetoothBlockedByPolicy);

    const unsub = subscribePrinterStatus((next) => {
      setStatus(next);
    });

    // Carrega automaticamente dispositivos já pareados (Android/Flutter) ou previamente permitidos (BLE Chrome)
    (async () => {
      const t = detectTransports();
      if (t.androidBtSupported || t.flutterBtSupported) {
        const paired = listAndroidPairedPrinters();
        setFoundDevices(paired);
        const preferred =
          paired.find((d) => d.isDefaultSaved) ||
          paired.find((d) => d.isPreferredMatch) ||
          paired[0];
        if (preferred) setSelectedAddress(preferred.address);
      } else if (t.webBluetoothSupported && !t.webBluetoothBlockedByPolicy) {
        const permitted = await listPreviouslyPermittedBlePrinters();
        if (permitted.length > 0) {
          setFoundDevices(permitted);
          const preferred =
            permitted.find((d) => d.isDefaultSaved) ||
            permitted.find((d) => d.isPreferredMatch) ||
            permitted[0];
          if (preferred) setSelectedAddress(preferred.address);
        }
      }
    })();

    return () => unsub();
  }, []);

  const updateCfg = (patch: Partial<ThermalPrinterConfig>) => {
    const next = saveThermalPrinterConfig(patch);
    setConfig(next);
    if (patch.paperWidthMm) {
      onUpdatePrinterSize(patch.paperWidthMm);
    }
  };

  const selectedDevice =
    foundDevices.find((d) => d.address === selectedAddress) ||
    foundDevices[0] ||
    null;

  const handleSearchPrinters = async () => {
    setIsSearching(true);
    setFeedback(null);
    setBlockedByPolicy(false);
    setNeedsAndroidPairing(false);
    try {
      const res = await searchBluetoothPrinters();
      if (res.devices.length > 0) {
        setFoundDevices(res.devices);
        const preferred =
          res.devices.find((d) => d.isDefaultSaved) ||
          res.devices.find((d) => d.isPreferredMatch) ||
          res.devices[0];
        if (preferred) setSelectedAddress(preferred.address);
      }
      if (res.blockedByPolicy) {
        setBlockedByPolicy(true);
        if (res.message) setFeedback({ type: 'info', text: res.message });
        return;
      }
      if (res.needsAndroidPairing) {
        setNeedsAndroidPairing(true);
        if (res.message) setFeedback({ type: 'info', text: res.message });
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
      if (res.message) {
        setFeedback({ type: 'info', text: res.message });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível buscar impressoras disponíveis.',
      });
    } finally {
      setIsSearching(false);
    }
  };

  const handleConnectSelected = async () => {
    if (!selectedDevice) {
      await handleSearchPrinters();
      return;
    }
    setIsConnecting(true);
    setFeedback(null);
    try {
      const next = await connectSelectedDevice(selectedDevice);
      setStatus(next);
      setFeedback({
        type: 'success',
        text: `Conectada em ${next.deviceName || selectedDevice.name}!`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || `Falha ao conectar em ${selectedDevice.name}.`,
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleReconnectDefault = async () => {
    setIsConnecting(true);
    setFeedback(null);
    try {
      const next = await reconnectDefaultPrinter();
      setStatus(next);
      setFeedback({
        type: 'success',
        text: `Reconectada à impressora padrão ${next.deviceName || config.defaultPrinterName}!`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível reconectar à impressora padrão.',
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    await disconnectPrinter();
    setFeedback({ type: 'info', text: 'Impressora desconectada.' });
  };

  const handleSaveDefaultPrinter = (dev?: PairedBluetoothDevice | null) => {
    const targetName = dev?.name || status.deviceName || config.deviceName;
    const targetAddr = dev?.address || status.deviceAddress || targetName;
    const targetTransport =
      dev?.transport || (status.transport ?? undefined);
    const next = saveDefaultPrinter({
      name: targetName,
      address: targetAddr,
      transport: targetTransport,
    });
    setConfig(next);
    setFoundDevices((prev) =>
      prev.map((item) => ({
        ...item,
        isDefaultSaved: item.address === targetAddr || item.name === targetName,
      }))
    );
    setFeedback({
      type: 'success',
      text: `${targetName} salva como impressora padrão (${next.paperWidthMm}mm).`,
    });
  };

  const handleClearDefaultPrinter = () => {
    const next = clearDefaultPrinter();
    setConfig(next);
    setFoundDevices((prev) => prev.map((item) => ({ ...item, isDefaultSaved: false })));
    setFeedback({ type: 'info', text: 'Impressora padrão removida.' });
  };

  const handleTestPrint = async () => {
    setIsTesting(true);
    setFeedback(null);
    try {
      const res = await printTestCoupon(settings.storeTradeName || settings.storeName);
      setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Conecte uma impressora real antes de imprimir o teste.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleRawBtTest = () => {
    const ok = printTestCouponViaRawBt(settings.storeTradeName || settings.storeName);
    setFeedback(
      ok
        ? { type: 'info', text: 'Cupom de teste enviado para o aplicativo RawBT.' }
        : { type: 'error', text: 'Não foi possível abrir o RawBT neste dispositivo.' }
    );
  };

  const handleConnectUsb = async () => {
    setIsConnecting(true);
    setFeedback(null);
    try {
      const next = await connectWebSerial();
      setStatus(next);
      setFeedback({ type: 'success', text: 'Impressora conectada via USB / Porta COM!' });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Não foi possível conectar via USB/Serial.',
      });
    } finally {
      setIsConnecting(false);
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

  const transportLabel =
    status.transport === 'android_bt'
      ? 'Android Bluetooth SPP'
      : status.transport === 'flutter_bt'
      ? 'App Flutter Bluetooth'
      : status.transport === 'web_bluetooth'
      ? 'Web Bluetooth (BLE GATT)'
      : status.transport === 'web_serial'
      ? 'USB / Serial'
      : null;

  return (
    <div className="space-y-3.5 animate-in slide-in-from-right-10 duration-300 pb-24 max-w-2xl mx-auto px-1 sm:px-3">
      {/* CABEÇALHO */}
      <div className="flex items-center justify-between gap-2 bg-white px-3.5 py-3 rounded-2xl border border-slate-100 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="p-2 bg-slate-100 hover:bg-slate-200 rounded-xl text-slate-600 active:scale-90 transition-all cursor-pointer"
          >
            <ArrowLeft size={18} />
          </button>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-black text-slate-800 tracking-tight uppercase truncate">
              Impressoras
            </h2>
            <p className="text-[10px] text-slate-400 font-semibold truncate">
              Térmica Bluetooth · Alvo: {config.deviceName}
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black uppercase border shrink-0 ${
            status.connected
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-slate-100 text-slate-600 border-slate-200'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              status.connected ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
            }`}
          />
          {status.connected ? 'Conectada' : 'Desconectada'}
        </span>
      </div>

      {/* STATUS REAL DA CONEXÃO */}
      <div
        className={`rounded-2xl p-4 border shadow-xs space-y-3 ${
          status.connected
            ? 'bg-emerald-50/70 border-emerald-200'
            : 'bg-white border-slate-100'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                status.connected
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-900 text-white'
              }`}
            >
              <Bluetooth size={20} />
            </div>
            <div className="min-w-0">
              <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                Status Real da Conexão
              </p>
              <h3 className="text-xs sm:text-sm font-black text-slate-900 uppercase truncate">
                {status.connected
                  ? status.deviceName || config.deviceName
                  : 'Nenhuma impressora conectada'}
              </h3>
              <p className="text-[11px] font-semibold text-slate-600 truncate">
                {status.connected
                  ? `${transportLabel || 'Bluetooth'} · Bobina ${config.paperWidthMm}mm`
                  : status.lastError
                  ? status.lastError
                  : `Pronta para buscar ${config.defaultPrinterName || config.deviceName}`}
              </p>
            </div>
          </div>

          {status.connected ? (
            <button
              type="button"
              onClick={handleDisconnect}
              className="px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 text-[10px] font-black uppercase flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition-all"
            >
              <Unplug size={13} />
              Desconectar
            </button>
          ) : config.defaultPrinterName ? (
            <button
              type="button"
              onClick={handleReconnectDefault}
              disabled={isConnecting}
              className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-[10px] font-black uppercase flex items-center gap-1.5 cursor-pointer shrink-0 active:scale-95 transition-all"
            >
              {isConnecting ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
              Reconectar
            </button>
          ) : null}
        </div>

        {/* IMPRESSORA PADRÃO SALVA */}
        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
          <div className="flex items-center gap-2 min-w-0">
            <Star
              size={14}
              className={config.defaultPrinterName ? 'text-amber-500 fill-amber-400 shrink-0' : 'text-slate-400 shrink-0'}
            />
            <span className="text-[11px] font-bold text-slate-700 truncate">
              {config.defaultPrinterName
                ? `Padrão salva: ${config.defaultPrinterName}`
                : `Nenhuma impressora padrão salva (modelo alvo: ${config.deviceName})`}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {status.connected && (
              <button
                type="button"
                onClick={() => handleSaveDefaultPrinter(null)}
                className="px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-700 hover:bg-emerald-100/60 text-[10px] font-black uppercase cursor-pointer"
              >
                Salvar Padrão
              </button>
            )}
            {config.defaultPrinterName && (
              <button
                type="button"
                onClick={handleClearDefaultPrinter}
                className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-400 hover:text-rose-600 cursor-pointer"
                title="Remover impressora padrão"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* FEEDBACK */}
      {feedback && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-semibold flex items-start gap-2.5 border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-blue-50 border-blue-200 text-blue-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
          ) : (
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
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
                Web Bluetooth bloqueado nesta pré-visualização
              </p>
              <p className="text-xs text-amber-800 leading-relaxed">
                Esta janela em iframe bloqueia a API Bluetooth por Permissions Policy. Abra o PWA/site em uma nova aba do Chrome ou use o App Android.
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

      {/* BUSCA E LISTA DE IMPRESSORAS */}
      <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">
              Impressoras Disponíveis
            </h3>
            <p className="text-[11px] text-slate-500">
              Ligue a impressora <b>{config.deviceName}</b> e busque abaixo.
            </p>
          </div>
          <button
            type="button"
            onClick={handleSearchPrinters}
            disabled={isSearching}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 shadow-sm cursor-pointer active:scale-95 transition-all shrink-0"
          >
            {isSearching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} />}
            {isSearching ? 'Buscando...' : 'Buscar impressoras'}
          </button>
        </div>

        {needsAndroidPairing && (transports.androidBtSupported || transports.flutterBtSupported) && (
          <button
            type="button"
            onClick={() => openAndroidBluetoothSettings()}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black uppercase flex items-center justify-center gap-2 cursor-pointer"
          >
            <Bluetooth size={14} />
            Parear MPT-11_3086 no Bluetooth do Android (PIN 0000 ou 1234)
          </button>
        )}

        {foundDevices.length > 0 ? (
          <div className="space-y-2">
            {foundDevices.map((dev) => {
              const isSelected = selectedDevice?.address === dev.address;
              const isActiveConnected =
                status.connected &&
                (status.deviceAddress === dev.address ||
                  status.deviceName?.toLowerCase() === dev.name.toLowerCase());
              return (
                <div
                  key={`${dev.transport}_${dev.address}`}
                  onClick={() => setSelectedAddress(dev.address)}
                  className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-blue-50/70 border-blue-300 ring-2 ring-blue-500/15'
                      : 'bg-slate-50/60 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isActiveConnected
                          ? 'bg-emerald-600 text-white'
                          : isSelected
                          ? 'bg-blue-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-600'
                      }`}
                    >
                      <Printer size={16} />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-xs font-black text-slate-900 truncate">{dev.name}</p>
                        {dev.isDefaultSaved && (
                          <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[9px] font-black uppercase">
                            Padrão
                          </span>
                        )}
                        {dev.isPreferredMatch && !dev.isDefaultSaved && (
                          <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[9px] font-black uppercase">
                            Compatível
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-mono text-slate-500 truncate">
                        {dev.address} · {dev.transport === 'web_bluetooth' ? 'BLE GATT' : 'Bluetooth SPP'}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSaveDefaultPrinter(dev);
                      }}
                      className="p-2 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-amber-600 cursor-pointer"
                      title="Salvar como impressora padrão"
                    >
                      <Star
                        size={14}
                        className={dev.isDefaultSaved ? 'text-amber-500 fill-amber-400' : ''}
                      />
                    </button>
                  </div>
                </div>
              );
            })}

            {/* AÇÕES DA IMPRESSORA SELECIONADA */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              {!status.connected ? (
                <button
                  type="button"
                  onClick={handleConnectSelected}
                  disabled={isConnecting || !selectedDevice}
                  className="py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {isConnecting ? <Loader2 size={14} className="animate-spin" /> : <Bluetooth size={14} />}
                  {isConnecting ? 'Conectando...' : 'Conectar'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="py-2.5 px-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 text-[11px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Unplug size={14} />
                  Desconectar
                </button>
              )}

              <button
                type="button"
                onClick={() => handleSaveDefaultPrinter(selectedDevice)}
                disabled={!selectedDevice}
                className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-[11px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Star size={14} />
                Salvar padrão
              </button>

              <button
                type="button"
                onClick={handleTestPrint}
                disabled={isTesting || !status.connected}
                className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-[11px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {isTesting ? <Loader2 size={14} className="animate-spin" /> : <Printer size={14} />}
                Imprimir teste
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-slate-50 border border-dashed border-slate-200 p-4 text-center space-y-2">
            <p className="text-xs font-bold text-slate-600">
              Nenhuma impressora listada no momento.
            </p>
            <p className="text-[11px] text-slate-500">
              Toque em <b>Buscar impressoras</b> para localizar a <b>MPT-11_3086</b> via BLE GATT ou ponte Android/Flutter.
            </p>
            {status.connected && (
              <button
                type="button"
                onClick={handleTestPrint}
                disabled={isTesting}
                className="mt-1 px-4 py-2 rounded-xl bg-slate-900 text-white text-[11px] font-black uppercase inline-flex items-center gap-1.5 cursor-pointer"
              >
                {isTesting ? <Loader2 size={13} className="animate-spin" /> : <Printer size={13} />}
                Imprimir teste agora
              </button>
            )}
          </div>
        )}
      </div>

      {/* CONFIGURAÇÃO DE PAPEL (58MM / 80MM) E CODIFICAÇÃO */}
      <div className="bg-white rounded-2xl p-4 border border-slate-100 shadow-xs space-y-3.5">
        <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">
          Configuração da Bobina & ESC/POS
        </h3>

        <div className="space-y-1.5">
          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
            Largura do Papel Térmico
          </label>
          <div className="grid grid-cols-2 gap-2">
            {[58, 80].map((size) => {
              const active = config.paperWidthMm === size;
              return (
                <button
                  key={size}
                  type="button"
                  onClick={() => updateCfg({ paperWidthMm: size as 58 | 80 })}
                  className={`py-2.5 px-3 rounded-xl border text-xs font-black uppercase transition-all cursor-pointer ${
                    active
                      ? 'bg-slate-900 border-slate-900 text-white shadow-xs'
                      : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {size} mm {size === 58 ? '(32 col)' : '(48 col)'}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
              Nome do Modelo Alvo
            </label>
            <input
              type="text"
              value={config.deviceName}
              onChange={(e) => updateCfg({ deviceName: e.target.value || 'MPT-11_3086' })}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 outline-none focus:border-blue-500"
              placeholder="MPT-11_3086"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">
              Tabela de Acentos
            </label>
            <select
              value={config.encoding}
              onChange={(e) => updateCfg({ encoding: e.target.value as ThermalEncoding })}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 outline-none"
            >
              <option value="cp850">CP850 (Padrão MPT-11 / Brasil)</option>
              <option value="wpc1252">Windows-1252</option>
              <option value="ascii">ASCII (Sem acentos)</option>
            </select>
          </div>
        </div>

        <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
          <div>
            <p className="text-xs font-bold text-slate-800">
              Usar impressão 58mm do sistema se offline
            </p>
            <p className="text-[10px] text-slate-500">
              Evita travar o PDV ou O.S. quando a impressora Bluetooth estiver desligada.
            </p>
          </div>
          <input
            type="checkbox"
            checked={config.autoFallbackToBrowser}
            onChange={(e) => updateCfg({ autoFallbackToBrowser: e.target.checked })}
            className="w-4 h-4 accent-blue-600 rounded shrink-0"
          />
        </label>

        {/* OPÇÕES ALTERNATIVAS (RAWBT / USB SERIAL) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={handleRawBtTest}
            className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ExternalLink size={13} />
            Testar via RawBT (Android)
          </button>

          {transports.webSerialSupported && (
            <button
              type="button"
              onClick={handleConnectUsb}
              className="py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-[10px] font-black uppercase flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Usb size={13} />
              Conectar USB / COM (PC)
            </button>
          )}
        </div>
      </div>

      {/* DIAGNÓSTICO TÉCNICO HONESTO (CHROME ANDROID BLE vs CLASSIC SPP) */}
      <div className="bg-white rounded-2xl border border-slate-100 shadow-xs overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTechnicalDetails((v) => !v)}
          className="w-full px-4 py-3 flex items-center justify-between text-left bg-slate-50 hover:bg-slate-100/70 transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 text-[11px] font-black uppercase text-slate-700">
            <Info size={14} className="text-blue-600" />
            Compatibilidade Bluetooth (Chrome Android & PWA)
          </span>
          <ChevronDown
            size={15}
            className={`text-slate-400 transition-transform ${showTechnicalDetails ? 'rotate-180' : ''}`}
          />
        </button>

        {showTechnicalDetails && (
          <div className="p-4 space-y-2.5 text-xs text-slate-600 leading-relaxed">
            <div className="grid grid-cols-2 gap-2 text-[10px] font-bold">
              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-400 block uppercase">Web Bluetooth (BLE)</span>
                <span className={compatibility.directBleAvailable ? 'text-emerald-700' : 'text-amber-700'}>
                  {compatibility.blockedByIframePolicy
                    ? 'Bloqueado no Preview'
                    : compatibility.directBleAvailable
                    ? 'Disponível'
                    : 'Indisponível'}
                </span>
              </div>
              <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                <span className="text-slate-400 block uppercase">Bluetooth Classic SPP</span>
                <span className={compatibility.nativeBridgeAvailable ? 'text-emerald-700' : 'text-amber-700'}>
                  {compatibility.nativeBridgeAvailable
                    ? 'Ativo via Ponte Nativa'
                    : 'Exige App Android / Flutter / RawBT'}
                </span>
              </div>
            </div>
            <p className="text-[11px] text-slate-700 font-medium">{compatibility.summary}</p>
            <p className="text-[11px] text-slate-500">{compatibility.recommendation}</p>
          </div>
        )}
      </div>
    </div>
  );
};

export default PrintersSettingsView;
