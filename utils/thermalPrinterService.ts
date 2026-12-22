import QRCode from 'qrcode';
import { AppSettings, ServiceOrder } from '../types';
import { getTrackingUrl } from '../utils';
import {
  buildPrinterTestPageEscPos,
  buildSaleReceiptEscPos,
  buildServiceOrderEscPos,
  DEFAULT_THERMAL_PRINTER_CONFIG,
  SaleEscPosMode,
  ThermalConnectionMode,
  ThermalPrinterConfig,
} from './escPosBuilder';
import { SaleReceiptPayload } from './saleReceiptGenerator';

const STORAGE_KEY = 'lc_thermal_printer_config_v1';

// UUIDs BLE GATT usados por placas térmicas dual-mode MPT-11 / MPT-II / GZP / GoJPRT
// Observação técnica: Web Bluetooth (Chrome Android) suporta APENAS BLE GATT.
// Impressoras que expõem exclusivamente Bluetooth Classic SPP (UUID 00001101)
// exigem ponte nativa Android/Flutter ou RawBT.
const BLE_SERVICE_UUIDS = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ae00-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000abf0-0000-1000-8000-00805f9b34fb',
  '0000fff0-0000-1000-8000-00805f9b34fb',
];

export type ActiveTransport = 'android_bt' | 'flutter_bt' | 'web_bluetooth' | 'web_serial' | null;

export interface PairedBluetoothDevice {
  name: string;
  address: string;
  transport: 'android_bt' | 'flutter_bt' | 'web_bluetooth' | 'web_serial';
  isPreferredMatch?: boolean;
  isDefaultSaved?: boolean;
}

export interface AvailableTransports {
  androidBtSupported: boolean;
  flutterBtSupported: boolean;
  webBluetoothSupported: boolean;
  webBluetoothBlockedByPolicy: boolean;
  webSerialSupported: boolean;
  isAndroidBrowser: boolean;
  isStandalonePwa: boolean;
  isSecureContext: boolean;
  isInIframe: boolean;
}

export interface BluetoothCompatibilityReport {
  directBleAvailable: boolean;
  nativeBridgeAvailable: boolean;
  classicSppSupportedInBrowser: false;
  webSerialAvailable: boolean;
  blockedByIframePolicy: boolean;
  summary: string;
  recommendation: string;
}

export interface SearchPrintersResult {
  devices: PairedBluetoothDevice[];
  connectedDevice?: ThermalPrinterStatus;
  blockedByPolicy?: boolean;
  needsAndroidPairing?: boolean;
  classicSppOnlyNotice?: boolean;
  cancelled?: boolean;
  message?: string;
}

export interface ThermalPrinterStatus {
  connected: boolean;
  transport: ActiveTransport;
  deviceName?: string;
  deviceAddress?: string;
  lastError?: string;
}

export interface PrintOrderResult {
  ok: boolean;
  method: 'android_bt' | 'flutter_bt' | 'web_bluetooth' | 'web_serial' | 'rawbt' | 'browser_print' | 'none';
  message: string;
  error?: string;
}

type StatusListener = (status: ThermalPrinterStatus) => void;

const listeners = new Set<StatusListener>();

let bleDevice: any = null;
let bleCharacteristic: any = null;
let serialPort: any = null;
let activeTransport: ActiveTransport = null;
let connectedName: string | undefined;
let connectedAddress: string | undefined;
let lastError: string | undefined;

function getAndroidBridge(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).AndroidBridge || null;
}

/**
 * Contrato opcional para futura integração Flutter WebView (ex.: blue_thermal_printer / print_bluetooth_thermal)
 * Métodos esperados no canal JS `window.FlutterBridge`:
 * - isBluetoothPrinterSupported(): boolean
 * - getPairedBluetoothDevices(): string (JSON { ok, devices: [{ name, address }] })
 * - connectBluetoothPrinter(addressOrName: string): Promise<string> | string (JSON { ok, name, address, error })
 * - printEscPosBase64(base64: string): Promise<string> | string (JSON { ok, error })
 * - getBluetoothPrinterStatus(): string (JSON { connected, name, address })
 * - disconnectBluetoothPrinter(): void
 */
function getFlutterBridge(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).FlutterBridge || null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function notifyListeners() {
  const snapshot = getPrinterStatus();
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore listener errors
    }
  });
}

export function subscribePrinterStatus(listener: StatusListener): () => void {
  listeners.add(listener);
  listener(getPrinterStatus());
  return () => {
    listeners.delete(listener);
  };
}

export function loadThermalPrinterConfig(): ThermalPrinterConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_THERMAL_PRINTER_CONFIG };
    const parsed = JSON.parse(raw);
    const merged: ThermalPrinterConfig = {
      ...DEFAULT_THERMAL_PRINTER_CONFIG,
      ...parsed,
      paperWidthMm: parsed?.paperWidthMm === 80 ? 80 : 58,
      columns: parsed?.paperWidthMm === 80 ? 48 : 32,
    };
    return merged;
  } catch {
    return { ...DEFAULT_THERMAL_PRINTER_CONFIG };
  }
}

export function saveThermalPrinterConfig(patch: Partial<ThermalPrinterConfig>): ThermalPrinterConfig {
  const current = loadThermalPrinterConfig();
  const next: ThermalPrinterConfig = {
    ...current,
    ...patch,
  };
  next.columns = next.paperWidthMm === 80 ? 48 : 32;
  next.printableWidthDots = next.paperWidthMm === 80 ? 576 : 384;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore quota errors
  }
  return next;
}

export function saveDefaultPrinter(device: {
  name: string;
  address?: string;
  transport?: 'android_bt' | 'flutter_bt' | 'web_bluetooth' | 'web_serial';
}): ThermalPrinterConfig {
  const next = saveThermalPrinterConfig({
    defaultPrinterName: device.name,
    defaultPrinterAddress: device.address || device.name,
    defaultPrinterTransport: device.transport,
    lastDeviceName: device.name,
    lastDeviceAddress: device.address,
  });
  notifyListeners();
  return next;
}

export function clearDefaultPrinter(): ThermalPrinterConfig {
  const next = saveThermalPrinterConfig({
    defaultPrinterName: undefined,
    defaultPrinterAddress: undefined,
    defaultPrinterTransport: undefined,
  });
  notifyListeners();
  return next;
}

export function isBluetoothBlockedByPermissionsPolicy(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const docAny = document as any;
    if (docAny.permissionsPolicy && typeof docAny.permissionsPolicy.allowsFeature === 'function') {
      if (docAny.permissionsPolicy.allowsFeature('bluetooth') === false) return true;
    }
    if (docAny.featurePolicy && typeof docAny.featurePolicy.allowsFeature === 'function') {
      if (docAny.featurePolicy.allowsFeature('bluetooth') === false) return true;
    }
  } catch {
    // ignore
  }
  return false;
}

function isPermissionsPolicyError(err: any): boolean {
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('permissions policy') ||
    msg.includes('feature policy') ||
    msg.includes('disallowed by permissions') ||
    msg.includes('disallowed by feature') ||
    (err?.name === 'SecurityError' && msg.includes('bluetooth'))
  );
}

export function openAndroidBluetoothSettings(): boolean {
  const bridge = getAndroidBridge() || getFlutterBridge();
  if (bridge && typeof bridge.openBluetoothSettings === 'function') {
    try {
      bridge.openBluetoothSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function detectTransports(): AvailableTransports {
  if (typeof window === 'undefined') {
    return {
      androidBtSupported: false,
      flutterBtSupported: false,
      webBluetoothSupported: false,
      webBluetoothBlockedByPolicy: false,
      webSerialSupported: false,
      isAndroidBrowser: false,
      isStandalonePwa: false,
      isSecureContext: false,
      isInIframe: false,
    };
  }
  const androidBridge = getAndroidBridge();
  const flutterBridge = getFlutterBridge();
  const androidBtSupported = Boolean(
    androidBridge &&
      typeof androidBridge.isBluetoothPrinterSupported === 'function' &&
      androidBridge.isBluetoothPrinterSupported()
  );
  const flutterBtSupported = Boolean(
    flutterBridge &&
      typeof flutterBridge.isBluetoothPrinterSupported === 'function' &&
      flutterBridge.isBluetoothPrinterSupported()
  );
  const nav = navigator as any;
  const ua = navigator.userAgent || '';
  let isInIframe = false;
  try {
    isInIframe = window.self !== window.top;
  } catch {
    isInIframe = true;
  }
  const isStandalonePwa = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      (nav as any).standalone === true
  );
  const webBluetoothSupported = Boolean(nav.bluetooth && typeof nav.bluetooth.requestDevice === 'function');
  const webBluetoothBlockedByPolicy = webBluetoothSupported && isBluetoothBlockedByPermissionsPolicy();
  return {
    androidBtSupported,
    flutterBtSupported,
    webBluetoothSupported,
    webBluetoothBlockedByPolicy,
    webSerialSupported: Boolean(nav.serial && typeof nav.serial.requestPort === 'function'),
    isAndroidBrowser: /Android/i.test(ua),
    isStandalonePwa,
    isSecureContext: Boolean(window.isSecureContext),
    isInIframe,
  };
}

export function getBluetoothCompatibilityReport(): BluetoothCompatibilityReport {
  const t = detectTransports();
  const nativeBridgeAvailable = t.androidBtSupported || t.flutterBtSupported;
  const directBleAvailable = t.webBluetoothSupported && !t.webBluetoothBlockedByPolicy && t.isSecureContext;

  if (nativeBridgeAvailable) {
    return {
      directBleAvailable,
      nativeBridgeAvailable: true,
      classicSppSupportedInBrowser: false,
      webSerialAvailable: t.webSerialSupported,
      blockedByIframePolicy: t.webBluetoothBlockedByPolicy,
      summary: 'Ponte Bluetooth nativa (SPP / RFCOMM) disponível neste aplicativo.',
      recommendation: 'Conecte diretamente à MPT-11_3086 pareada nas configurações Bluetooth do celular.',
    };
  }

  if (t.webBluetoothBlockedByPolicy) {
    return {
      directBleAvailable: false,
      nativeBridgeAvailable: false,
      classicSppSupportedInBrowser: false,
      webSerialAvailable: t.webSerialSupported,
      blockedByIframePolicy: true,
      summary: 'Esta janela de pré-visualização bloqueia Web Bluetooth por Permissions Policy.',
      recommendation: 'Abra o PWA instalado ou em aba direta HTTPS no Google Chrome para testar BLE, ou use App Android/Flutter ou RawBT para Bluetooth Classic SPP.',
    };
  }

  if (t.isAndroidBrowser) {
    return {
      directBleAvailable,
      nativeBridgeAvailable: false,
      classicSppSupportedInBrowser: false,
      webSerialAvailable: false,
      blockedByIframePolicy: false,
      summary: directBleAvailable
        ? 'Chrome no Android suporta apenas Bluetooth Low Energy (BLE GATT) via Web Bluetooth. Web Serial não existe no Chrome Android e Bluetooth Classic SPP não é exposto a sites/PWAs.'
        : 'Web Bluetooth indisponível neste navegador Android e Bluetooth Classic SPP não é acessível diretamente via navegador.',
      recommendation:
        'Se a MPT-11_3086 tiver modo BLE GATT ativo, ela aparecerá em "Buscar Impressoras". Se operar apenas em Bluetooth Classic SPP, a comunicação direta exige o App Android/Flutter (RFCOMM SPP) ou envio via RawBT / Impressão 58mm.',
    };
  }

  return {
    directBleAvailable,
    nativeBridgeAvailable: false,
    classicSppSupportedInBrowser: false,
    webSerialAvailable: t.webSerialSupported,
    blockedByIframePolicy: false,
    summary: directBleAvailable
      ? 'Navegador desktop com Web Bluetooth (BLE GATT) e/ou USB Serial disponíveis.'
      : 'Sem ponte Bluetooth nativa neste ambiente; use Chrome/Edge (BLE ou USB/COM) ou impressão 58mm.',
    recommendation: 'Para impressoras 58mm via Bluetooth Classic SPP em celulares, utilize o app nativo (Android/Flutter) ou RawBT.',
  };
}

export function getPrinterStatus(): ThermalPrinterStatus {
  const androidBridge = getAndroidBridge();
  if (androidBridge && typeof androidBridge.getBluetoothPrinterStatus === 'function') {
    try {
      const parsed = JSON.parse(androidBridge.getBluetoothPrinterStatus());
      if (parsed?.connected) {
        return {
          connected: true,
          transport: 'android_bt',
          deviceName: parsed.name || connectedName || 'MPT-11_3086',
          deviceAddress: parsed.address || connectedAddress,
        };
      }
      if (activeTransport === 'android_bt') {
        activeTransport = null;
      }
    } catch {
      // ignore parse errors
    }
  }

  const flutterBridge = getFlutterBridge();
  if (flutterBridge && typeof flutterBridge.getBluetoothPrinterStatus === 'function') {
    try {
      const raw = flutterBridge.getBluetoothPrinterStatus();
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (parsed?.connected) {
        return {
          connected: true,
          transport: 'flutter_bt',
          deviceName: parsed.name || connectedName || 'MPT-11_3086',
          deviceAddress: parsed.address || connectedAddress,
        };
      }
      if (activeTransport === 'flutter_bt') {
        activeTransport = null;
      }
    } catch {
      // ignore parse errors
    }
  }

  if (activeTransport === 'web_bluetooth') {
    const alive = Boolean(bleDevice?.gatt?.connected && bleCharacteristic);
    if (!alive) {
      activeTransport = null;
      bleCharacteristic = null;
    } else {
      return {
        connected: true,
        transport: 'web_bluetooth',
        deviceName: connectedName || bleDevice?.name || 'MPT-11_3086',
        deviceAddress: connectedAddress || bleDevice?.id,
      };
    }
  }

  if (activeTransport === 'web_serial') {
    if (!serialPort?.writable) {
      activeTransport = null;
    } else {
      return {
        connected: true,
        transport: 'web_serial',
        deviceName: connectedName || 'Porta Serial / USB',
        deviceAddress: connectedAddress,
      };
    }
  }

  return {
    connected: false,
    transport: null,
    deviceName: connectedName,
    deviceAddress: connectedAddress,
    lastError,
  };
}

function isTargetPrinterName(name: string, config: ThermalPrinterConfig): boolean {
  const n = (name || '').toLowerCase();
  const target = (config.defaultPrinterName || config.deviceName || 'MPT-11_3086').toLowerCase();
  return (
    n === target ||
    n.includes(target) ||
    n.includes('mpt-11') ||
    n.includes('mpt11') ||
    n.includes('3086') ||
    n.includes('mpt23086') ||
    n.includes('mpt-2') ||
    n.includes('mpt2') ||
    n.includes('mpt-ii') ||
    n.includes('mini printer') ||
    n.includes('gzp') ||
    n.includes('printer') ||
    n.includes('pos')
  );
}

export function listAndroidPairedPrinters(): PairedBluetoothDevice[] {
  const bridge = getAndroidBridge() || getFlutterBridge();
  const transportKind: 'android_bt' | 'flutter_bt' = getAndroidBridge() ? 'android_bt' : 'flutter_bt';
  if (!bridge || typeof bridge.getPairedBluetoothDevices !== 'function') {
    return [];
  }
  const cfg = loadThermalPrinterConfig();
  try {
    const raw = bridge.getPairedBluetoothDevices();
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed?.ok || !Array.isArray(parsed.devices)) {
      if (parsed?.error) {
        lastError = String(parsed.error);
      }
      return [];
    }
    const list: PairedBluetoothDevice[] = parsed.devices.map((d: any) => {
      const name = String(d.name || 'Dispositivo Bluetooth');
      const address = String(d.address || '');
      const isDefaultSaved = Boolean(
        (cfg.defaultPrinterAddress && address && address.toLowerCase() === cfg.defaultPrinterAddress.toLowerCase()) ||
          (cfg.defaultPrinterName && name.toLowerCase() === cfg.defaultPrinterName.toLowerCase())
      );
      return {
        name,
        address,
        transport: transportKind,
        isPreferredMatch: isTargetPrinterName(name, cfg),
        isDefaultSaved,
      };
    });
    list.sort((a, b) => {
      if (Boolean(b.isDefaultSaved) !== Boolean(a.isDefaultSaved)) {
        return Number(Boolean(b.isDefaultSaved)) - Number(Boolean(a.isDefaultSaved));
      }
      return Number(Boolean(b.isPreferredMatch)) - Number(Boolean(a.isPreferredMatch));
    });
    return list;
  } catch (err: any) {
    lastError = err?.message || 'Erro ao listar dispositivos Bluetooth pareados';
    return [];
  }
}

export async function listPreviouslyPermittedBlePrinters(): Promise<PairedBluetoothDevice[]> {
  if (typeof navigator === 'undefined') return [];
  const nav = navigator as any;
  if (!nav.bluetooth || typeof nav.bluetooth.getDevices !== 'function' || isBluetoothBlockedByPermissionsPolicy()) {
    return [];
  }
  const cfg = loadThermalPrinterConfig();
  try {
    const devices: any[] = await nav.bluetooth.getDevices();
    return devices
      .filter((d) => Boolean(d?.gatt))
      .map((d) => {
        const name = String(d.name || 'Impressora BLE');
        const address = String(d.id || name);
        const isDefaultSaved = Boolean(
          (cfg.defaultPrinterAddress && address === cfg.defaultPrinterAddress) ||
            (cfg.defaultPrinterName && name.toLowerCase() === cfg.defaultPrinterName.toLowerCase())
        );
        return {
          name,
          address,
          transport: 'web_bluetooth' as const,
          isPreferredMatch: isTargetPrinterName(name, cfg),
          isDefaultSaved,
        };
      });
  } catch {
    return [];
  }
}

export async function connectAndroidBluetooth(addressOrName?: string): Promise<ThermalPrinterStatus> {
  const androidBridge = getAndroidBridge();
  const flutterBridge = getFlutterBridge();
  const bridge = androidBridge || flutterBridge;
  const transportName: ActiveTransport = androidBridge ? 'android_bt' : 'flutter_bt';

  if (!bridge || typeof bridge.connectBluetoothPrinter !== 'function') {
    throw new Error('Ponte Bluetooth nativa (SPP) indisponível neste navegador. Use BLE GATT (se compatível), RawBT ou App Android/Flutter.');
  }
  const cfg = loadThermalPrinterConfig();
  const target = addressOrName || cfg.defaultPrinterAddress || cfg.lastDeviceAddress || cfg.deviceName || 'MPT-11_3086';

  const raw = await Promise.resolve(bridge.connectBluetoothPrinter(target));
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!parsed?.ok) {
    lastError = parsed?.error || `Não foi possível conectar em ${target}.`;
    notifyListeners();
    throw new Error(lastError);
  }

  activeTransport = transportName;
  connectedName = parsed.name || cfg.deviceName;
  connectedAddress = parsed.address || target;
  lastError = undefined;
  saveThermalPrinterConfig({
    lastDeviceName: connectedName,
    lastDeviceAddress: connectedAddress,
  });
  notifyListeners();
  return getPrinterStatus();
}

async function discoverWritableCharacteristic(server: any): Promise<any> {
  for (const svcUuid of BLE_SERVICE_UUIDS) {
    try {
      const service = await server.getPrimaryService(svcUuid);
      const chars = await service.getCharacteristics();
      const writable = chars.find(
        (c: any) => c.properties?.writeWithoutResponse || c.properties?.write
      );
      if (writable) return writable;
    } catch {
      // serviço não presente nesta impressora
    }
  }

  const services = await server.getPrimaryServices();
  for (const service of services) {
    try {
      const chars = await service.getCharacteristics();
      const writable = chars.find(
        (c: any) => c.properties?.writeWithoutResponse || c.properties?.write
      );
      if (writable) return writable;
    } catch {
      // ignore
    }
  }

  throw new Error('Nenhum canal GATT ESC/POS de escrita encontrado. Se esta unidade MPT-11_3086 usar apenas Bluetooth Classic SPP, conecte pelo App Android/Flutter ou RawBT.');
}

async function attachBleDevice(device: any, fallbackName: string): Promise<ThermalPrinterStatus> {
  if (!device?.gatt) {
    throw new Error('Este dispositivo não expõe serviço BLE GATT pelo navegador.');
  }

  const server = await device.gatt.connect();
  const char = await discoverWritableCharacteristic(server);

  device.addEventListener?.('gattserverdisconnected', () => {
    if (activeTransport === 'web_bluetooth') {
      activeTransport = null;
      bleCharacteristic = null;
      lastError = 'Conexão Bluetooth BLE perdida com a impressora.';
      notifyListeners();
    }
  });

  bleDevice = device;
  bleCharacteristic = char;
  activeTransport = 'web_bluetooth';
  connectedName = device.name || fallbackName;
  connectedAddress = device.id;
  lastError = undefined;
  saveThermalPrinterConfig({
    lastDeviceName: connectedName,
    lastDeviceAddress: connectedAddress,
  });
  notifyListeners();
  return getPrinterStatus();
}

export async function connectWebBluetooth(targetIdOrName?: string): Promise<ThermalPrinterStatus> {
  const nav = navigator as any;
  if (!nav.bluetooth || typeof nav.bluetooth.requestDevice !== 'function') {
    throw new Error('Web Bluetooth não está disponível neste navegador. Use Chrome no Android/PC fora de pré-visualização ou App Android/Flutter.');
  }
  if (isBluetoothBlockedByPermissionsPolicy()) {
    throw new Error('BLUETOOTH_BLOCKED_BY_POLICY');
  }

  const cfg = loadThermalPrinterConfig();

  // Tenta reconexão direta se já houver permissão BLE prévia para o endereço/nome informado
  if (targetIdOrName && typeof nav.bluetooth.getDevices === 'function') {
    try {
      const permitted: any[] = await nav.bluetooth.getDevices();
      const matched = permitted.find(
        (d) =>
          d?.id === targetIdOrName ||
          (d?.name && d.name.toLowerCase() === targetIdOrName.toLowerCase())
      );
      if (matched) {
        return await attachBleDevice(matched, cfg.deviceName);
      }
    } catch {
      // prossegue para requestDevice
    }
  }

  let device: any;
  try {
    device = await nav.bluetooth.requestDevice({
      filters: [
        { namePrefix: 'MPT-11' },
        { namePrefix: 'MPT' },
        { namePrefix: 'Mini' },
        { namePrefix: 'GZP' },
        { namePrefix: 'BlueTooth' },
        { namePrefix: 'Printer' },
        { name: cfg.deviceName || 'MPT-11_3086' },
      ],
      optionalServices: BLE_SERVICE_UUIDS,
    });
  } catch (err: any) {
    if (isPermissionsPolicyError(err)) {
      throw new Error('BLUETOOTH_BLOCKED_BY_POLICY');
    }
    const msg = String(err?.message || '').toLowerCase();
    if (err?.name === 'NotFoundError' && /cancel/.test(msg)) {
      throw new Error('BLUETOOTH_CANCELLED');
    }
    if (err?.name === 'NotFoundError') {
      try {
        device = await nav.bluetooth.requestDevice({
          acceptAllDevices: true,
          optionalServices: BLE_SERVICE_UUIDS,
        });
      } catch (err2: any) {
        if (isPermissionsPolicyError(err2)) {
          throw new Error('BLUETOOTH_BLOCKED_BY_POLICY');
        }
        if (err2?.name === 'NotFoundError' && /cancel/.test(String(err2?.message || '').toLowerCase())) {
          throw new Error('BLUETOOTH_CANCELLED');
        }
        throw err2;
      }
    } else {
      throw err;
    }
  }

  return await attachBleDevice(device, cfg.deviceName);
}

export async function connectSelectedDevice(device: PairedBluetoothDevice): Promise<ThermalPrinterStatus> {
  if (device.transport === 'android_bt' || device.transport === 'flutter_bt') {
    return await connectAndroidBluetooth(device.address || device.name);
  }
  if (device.transport === 'web_bluetooth') {
    return await connectWebBluetooth(device.address || device.name);
  }
  if (device.transport === 'web_serial') {
    return await connectWebSerial();
  }
  throw new Error('Tipo de transporte não suportado.');
}

export async function reconnectDefaultPrinter(): Promise<ThermalPrinterStatus> {
  const cfg = loadThermalPrinterConfig();
  const transports = detectTransports();
  const target = cfg.defaultPrinterAddress || cfg.defaultPrinterName || cfg.lastDeviceAddress || cfg.deviceName;

  if (!target) {
    throw new Error('Nenhuma impressora padrão salva.');
  }

  if (transports.androidBtSupported || transports.flutterBtSupported) {
    return await connectAndroidBluetooth(target);
  }

  if (transports.webBluetoothSupported && !transports.webBluetoothBlockedByPolicy) {
    const permitted = await listPreviouslyPermittedBlePrinters();
    const match = permitted.find(
      (d) =>
        d.address === target ||
        d.name.toLowerCase() === (cfg.defaultPrinterName || target).toLowerCase()
    );
    if (match) {
      return await connectWebBluetooth(match.address);
    }
    throw new Error('No Chrome, toque em "Buscar Impressoras" e selecione a impressora BLE (ou use App Android/Flutter para reconexão automática Classic SPP).');
  }

  throw new Error('Nenhuma ponte Bluetooth disponível para reconectar automaticamente.');
}

export async function searchBluetoothPrinters(): Promise<SearchPrintersResult> {
  const transports = detectTransports();
  const cfg = loadThermalPrinterConfig();

  // 1. Ponte nativa Android / Flutter: lista dispositivos pareados reais (Bluetooth Classic SPP)
  if (transports.androidBtSupported || transports.flutterBtSupported) {
    const devices = listAndroidPairedPrinters();
    if (devices.length === 0) {
      return {
        devices: [],
        needsAndroidPairing: true,
        message: lastError || `Nenhuma impressora pareada encontrada. Pareie "${cfg.deviceName}" nas configurações Bluetooth do Android (PIN 0000 ou 1234).`,
      };
    }
    return {
      devices,
      message: `${devices.length} dispositivo${devices.length > 1 ? 's' : ''} pareado${devices.length > 1 ? 's' : ''}. Selecione a impressora e toque em Conectar.`,
    };
  }

  // 2. Navegador dentro de pré-visualização/iframe bloqueando Bluetooth
  if (transports.webBluetoothBlockedByPolicy) {
    return {
      devices: [],
      blockedByPolicy: true,
      message: 'A janela de pré-visualização bloqueia o Web Bluetooth por Permissions Policy. Abra o PWA/site diretamente no Chrome fora do preview.',
    };
  }

  // 3. Chrome/Edge com Web Bluetooth (BLE GATT)
  if (transports.webBluetoothSupported) {
    try {
      const connected = await connectWebBluetooth();
      return {
        devices: [
          {
            name: connected.deviceName || cfg.deviceName,
            address: connected.deviceAddress || 'ble',
            transport: 'web_bluetooth',
            isPreferredMatch: true,
            isDefaultSaved: cfg.defaultPrinterAddress === connected.deviceAddress,
          },
        ],
        connectedDevice: connected,
        message: `Conectada via BLE GATT em ${connected.deviceName || cfg.deviceName}!`,
      };
    } catch (err: any) {
      if (err?.message === 'BLUETOOTH_BLOCKED_BY_POLICY' || isPermissionsPolicyError(err)) {
        return {
          devices: [],
          blockedByPolicy: true,
          message: 'O navegador bloqueou o Bluetooth nesta pré-visualização. Abra o sistema em aba direta do Chrome/PWA.',
        };
      }
      if (err?.message === 'BLUETOOTH_CANCELLED') {
        const previouslyPermitted = await listPreviouslyPermittedBlePrinters();
        return {
          devices: previouslyPermitted,
          cancelled: true,
          classicSppOnlyNotice: transports.isAndroidBrowser,
          message: transports.isAndroidBrowser
            ? 'Seleção cancelada. Se a MPT-11_3086 não apareceu na lista do Chrome, ela pode operar somente em Bluetooth Classic SPP (que o Chrome Android não exibe em Web Bluetooth — use App Android/Flutter ou RawBT).'
            : 'Busca cancelada pelo usuário.',
        };
      }
      throw err;
    }
  }

  // 4. Sem Web Bluetooth neste navegador
  return {
    devices: [],
    blockedByPolicy: transports.isInIframe,
    classicSppOnlyNotice: transports.isAndroidBrowser,
    message: transports.isAndroidBrowser
      ? 'Este navegador Android não libera acesso direto a Bluetooth Bluetooth/SPP. Utilize o App Android instalado, futura versão Flutter, RawBT ou impressão 58mm.'
      : 'Web Bluetooth não suportado neste navegador. Utilize Google Chrome ou Microsoft Edge.',
  };
}

export async function connectWebSerial(): Promise<ThermalPrinterStatus> {
  const nav = navigator as any;
  if (!nav.serial || typeof nav.serial.requestPort !== 'function') {
    throw new Error('Web Serial (USB / Porta COM) não é suportado no Android Chrome. Disponível apenas no Chrome/Edge Desktop.');
  }

  const cfg = loadThermalPrinterConfig();
  const port = await nav.serial.requestPort();
  await port.open({ baudRate: cfg.baudRate || 9600 });

  serialPort = port;
  activeTransport = 'web_serial';
  connectedName = `${cfg.model} (Serial ${cfg.baudRate}bps)`;
  connectedAddress = 'serial';
  lastError = undefined;
  notifyListeners();
  return getPrinterStatus();
}

export async function disconnectPrinter(): Promise<void> {
  const androidBridge = getAndroidBridge();
  const flutterBridge = getFlutterBridge();

  if (activeTransport === 'android_bt' && androidBridge?.disconnectBluetoothPrinter) {
    try {
      androidBridge.disconnectBluetoothPrinter();
    } catch {
      // ignore
    }
  }
  if (activeTransport === 'flutter_bt' && flutterBridge?.disconnectBluetoothPrinter) {
    try {
      flutterBridge.disconnectBluetoothPrinter();
    } catch {
      // ignore
    }
  }
  if (bleDevice?.gatt?.connected) {
    try {
      bleDevice.gatt.disconnect();
    } catch {
      // ignore
    }
  }
  if (serialPort) {
    try {
      await serialPort.close();
    } catch {
      // ignore
    }
  }
  bleDevice = null;
  bleCharacteristic = null;
  serialPort = null;
  activeTransport = null;
  connectedName = undefined;
  connectedAddress = undefined;
  lastError = undefined;
  notifyListeners();
}

export async function connectPrinter(
  mode: ThermalConnectionMode,
  targetAddress?: string
): Promise<ThermalPrinterStatus> {
  const transports = detectTransports();
  if (mode === 'android_bt' || mode === 'flutter_bt') {
    return connectAndroidBluetooth(targetAddress);
  }
  if (mode === 'web_bluetooth') {
    return connectWebBluetooth(targetAddress);
  }
  if (mode === 'web_serial') {
    return connectWebSerial();
  }
  if (mode === 'auto') {
    if (transports.androidBtSupported || transports.flutterBtSupported) {
      return connectAndroidBluetooth(targetAddress);
    }
    if (transports.webBluetoothBlockedByPolicy) {
      throw new Error('BLUETOOTH_BLOCKED_BY_POLICY');
    }
    if (transports.webBluetoothSupported) {
      return connectWebBluetooth(targetAddress);
    }
    if (transports.webSerialSupported) {
      return connectWebSerial();
    }
    throw new Error(
      'Bluetooth direto não disponível neste navegador. Use App Android/Flutter, RawBT ou impressão 58mm.'
    );
  }
  throw new Error('Modo "Impressão 58mm" não requer pareamento prévio — basta imprimir.');
}

async function sendRawEscPos(data: Uint8Array): Promise<'android_bt' | 'flutter_bt' | 'web_bluetooth' | 'web_serial'> {
  const cfg = loadThermalPrinterConfig();
  const status = getPrinterStatus();

  if (status.connected && (status.transport === 'android_bt' || status.transport === 'flutter_bt')) {
    const bridge = status.transport === 'android_bt' ? getAndroidBridge() : getFlutterBridge();
    const base64 = uint8ToBase64(data);
    const raw = await Promise.resolve(bridge.printEscPosBase64(base64));
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!parsed?.ok) {
      lastError = parsed?.error || 'Falha ao enviar comandos ESC/POS pela ponte nativa.';
      activeTransport = null;
      notifyListeners();
      throw new Error(lastError);
    }
    lastError = undefined;
    return status.transport;
  }

  if (status.connected && status.transport === 'web_bluetooth' && bleCharacteristic) {
    if (!bleDevice?.gatt?.connected) {
      activeTransport = null;
      bleCharacteristic = null;
      lastError = 'A impressora BLE foi desconectada.';
      notifyListeners();
      throw new Error(lastError);
    }
    try {
      const chunkSize = Math.max(20, Math.min(180, cfg.chunkSize || 64));
      const delayMs = Math.max(5, Math.min(120, cfg.chunkDelayMs || 20));
      const canWriteWithoutResp = Boolean(bleCharacteristic.properties?.writeWithoutResponse);

      for (let offset = 0; offset < data.length; offset += chunkSize) {
        const slice = data.slice(offset, offset + chunkSize);
        if (canWriteWithoutResp && typeof bleCharacteristic.writeValueWithoutResponse === 'function') {
          await bleCharacteristic.writeValueWithoutResponse(slice);
        } else {
          await bleCharacteristic.writeValue(slice);
        }
        if (offset + chunkSize < data.length) {
          await sleep(delayMs);
        }
      }
      lastError = undefined;
      return 'web_bluetooth';
    } catch (err: any) {
      lastError = err?.message || 'Erro de transmissão BLE GATT.';
      activeTransport = null;
      bleCharacteristic = null;
      notifyListeners();
      throw new Error(lastError);
    }
  }

  if (status.connected && status.transport === 'web_serial' && serialPort?.writable) {
    const writer = serialPort.writable.getWriter();
    try {
      const chunkSize = Math.max(64, Math.min(512, (cfg.chunkSize || 64) * 2));
      for (let offset = 0; offset < data.length; offset += chunkSize) {
        await writer.write(data.slice(offset, offset + chunkSize));
        if (offset + chunkSize < data.length) {
          await sleep(10);
        }
      }
      lastError = undefined;
    } catch (err: any) {
      lastError = err?.message || 'Erro ao escrever na porta Serial/USB.';
      activeTransport = null;
      notifyListeners();
      throw new Error(lastError);
    } finally {
      writer.releaseLock();
    }
    return 'web_serial';
  }

  throw new Error('Impressora térmica não conectada.');
}

export function sendEscPosViaRawBt(data: Uint8Array): boolean {
  try {
    const base64 = uint8ToBase64(data);
    const link = document.createElement('a');
    link.href = `rawbt:base64,${base64}`;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      try {
        document.body.removeChild(link);
      } catch {
        // ignore
      }
    }, 300);
    return true;
  } catch {
    return false;
  }
}

export async function generateOrderQrDataUrl(
  order: ServiceOrder,
  settings: AppSettings
): Promise<string | null> {
  try {
    const trackingToken = order.trackingToken || order.id;
    const url = getTrackingUrl(trackingToken, settings);
    return await QRCode.toDataURL(url, {
      width: 192,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    });
  } catch {
    return null;
  }
}

async function ensureConnectedForPrint(cfg: ThermalPrinterConfig): Promise<ThermalPrinterStatus> {
  let status = getPrinterStatus();
  if (status.connected) return status;

  const transports = detectTransports();
  if (
    (transports.androidBtSupported || transports.flutterBtSupported) &&
    (cfg.preferredMode === 'auto' || cfg.preferredMode === 'android_bt' || cfg.preferredMode === 'flutter_bt')
  ) {
    try {
      await connectAndroidBluetooth(cfg.defaultPrinterAddress || cfg.lastDeviceAddress || cfg.deviceName || 'MPT-11_3086');
      status = getPrinterStatus();
    } catch {
      // erro já tratado em lastError; segue para fallback
    }
  } else if (
    transports.webBluetoothSupported &&
    !transports.webBluetoothBlockedByPolicy &&
    (cfg.defaultPrinterAddress || cfg.defaultPrinterName)
  ) {
    try {
      const permitted = await listPreviouslyPermittedBlePrinters();
      const target = permitted.find(
        (d) =>
          d.address === cfg.defaultPrinterAddress ||
          (cfg.defaultPrinterName && d.name.toLowerCase() === cfg.defaultPrinterName.toLowerCase())
      );
      if (target) {
        await connectWebBluetooth(target.address);
        status = getPrinterStatus();
      }
    } catch {
      // fallback seguro abaixo sem travar o app
    }
  }

  return status;
}

export async function printServiceOrderThermal(
  order: ServiceOrder,
  settings: AppSettings,
  currentUserName?: string,
  qrCodeDataUrl?: string | null,
  onBrowserFallback?: () => void
): Promise<PrintOrderResult> {
  const cfg = loadThermalPrinterConfig();

  if (cfg.preferredMode === 'browser_print') {
    onBrowserFallback?.();
    return {
      ok: true,
      method: 'browser_print',
      message: `Abrindo impressão otimizada ${cfg.paperWidthMm}mm...`,
    };
  }

  const status = await ensureConnectedForPrint(cfg);

  if (status.connected) {
    try {
      const effectiveQr =
        qrCodeDataUrl !== undefined
          ? qrCodeDataUrl
          : cfg.printQrCode
          ? await generateOrderQrDataUrl(order, settings)
          : null;
      const bytes = await buildServiceOrderEscPos(
        order,
        settings,
        cfg,
        currentUserName,
        effectiveQr
      );
      const used = await sendRawEscPos(bytes);
      return {
        ok: true,
        method: used,
        message: `Cupom O.S. #${order.id} impresso em ${status.deviceName || cfg.deviceName}!`,
      };
    } catch (err: any) {
      lastError = err?.message || 'Erro ao imprimir na impressora térmica.';
      notifyListeners();
      if (cfg.autoFallbackToBrowser && onBrowserFallback) {
        onBrowserFallback();
        return {
          ok: true,
          method: 'browser_print',
          message: `Falha no Bluetooth (${lastError}). Abrindo impressão ${cfg.paperWidthMm}mm...`,
          error: lastError,
        };
      }
      return {
        ok: false,
        method: 'none',
        message: lastError,
        error: lastError,
      };
    }
  }

  if (cfg.autoFallbackToBrowser && onBrowserFallback) {
    onBrowserFallback();
    return {
      ok: true,
      method: 'browser_print',
      message: `Impressora ${cfg.defaultPrinterName || cfg.deviceName} não conectada — abrindo impressão ${cfg.paperWidthMm}mm.`,
    };
  }

  return {
    ok: false,
    method: 'none',
    message: `Conecte a impressora ${cfg.defaultPrinterName || cfg.deviceName} em Ajustes → Impressoras.`,
  };
}

export async function printSaleDocumentThermal(
  payload: SaleReceiptPayload,
  settings: AppSettings,
  options?: {
    mode?: SaleEscPosMode;
    copyLabel?: string;
  },
  onBrowserFallback?: () => void
): Promise<PrintOrderResult> {
  const cfg = loadThermalPrinterConfig();
  const mode: SaleEscPosMode = options?.mode || 'full';
  const docTitle =
    mode === 'payment'
      ? 'Comprovante de pagamento'
      : mode === 'summary'
      ? 'Resumo da venda'
      : options?.copyLabel
      ? `2ª via do cupom #${payload.transactionId}`
      : `Cupom #${payload.transactionId}`;

  if (cfg.preferredMode === 'browser_print') {
    onBrowserFallback?.();
    return {
      ok: true,
      method: 'browser_print',
      message: `Abrindo ${docTitle.toLowerCase()} em ${cfg.paperWidthMm}mm...`,
    };
  }

  const status = await ensureConnectedForPrint(cfg);

  if (status.connected) {
    try {
      const bytes = buildSaleReceiptEscPos(payload, settings, cfg, options);
      const used = await sendRawEscPos(bytes);
      return {
        ok: true,
        method: used,
        message: `${docTitle} impresso em ${status.deviceName || cfg.deviceName}!`,
      };
    } catch (err: any) {
      lastError = err?.message || 'Falha ao enviar para a impressora térmica.';
      notifyListeners();
      if (cfg.autoFallbackToBrowser && onBrowserFallback) {
        onBrowserFallback();
        return {
          ok: true,
          method: 'browser_print',
          message: `Falha na térmica (${lastError}). Abrindo impressão ${cfg.paperWidthMm}mm...`,
          error: lastError,
        };
      }
      return {
        ok: false,
        method: 'none',
        message: lastError,
        error: lastError,
      };
    }
  }

  if (cfg.autoFallbackToBrowser && onBrowserFallback) {
    onBrowserFallback();
    return {
      ok: true,
      method: 'browser_print',
      message: `Impressora ${cfg.defaultPrinterName || cfg.deviceName} offline — abrindo impressão ${cfg.paperWidthMm}mm.`,
    };
  }

  return {
    ok: false,
    method: 'none',
    message: `Impressora ${cfg.defaultPrinterName || cfg.deviceName} desconectada. Conecte em Ajustes → Impressoras.`,
  };
}

export function printSaleDocumentViaRawBt(
  payload: SaleReceiptPayload,
  settings: AppSettings,
  options?: {
    mode?: SaleEscPosMode;
    copyLabel?: string;
  }
): boolean {
  const cfg = loadThermalPrinterConfig();
  const bytes = buildSaleReceiptEscPos(payload, settings, cfg, options);
  return sendEscPosViaRawBt(bytes);
}

export async function printServiceOrderViaRawBt(
  order: ServiceOrder,
  settings: AppSettings,
  currentUserName?: string
): Promise<boolean> {
  const cfg = loadThermalPrinterConfig();
  const qr = cfg.printQrCode ? await generateOrderQrDataUrl(order, settings) : null;
  const bytes = await buildServiceOrderEscPos(order, settings, cfg, currentUserName, qr);
  return sendEscPosViaRawBt(bytes);
}

export async function printTestCoupon(storeName?: string): Promise<PrintOrderResult> {
  const cfg = loadThermalPrinterConfig();
  const bytes = buildPrinterTestPageEscPos(cfg, storeName);
  const status = await ensureConnectedForPrint(cfg);

  if (!status.connected) {
    throw new Error(`Conecte a impressora ${cfg.defaultPrinterName || cfg.deviceName} antes de testar.`);
  }

  const used = await sendRawEscPos(bytes);
  return {
    ok: true,
    method: used,
    message: `Cupom de teste (${cfg.paperWidthMm}mm) enviado para ${status.deviceName || cfg.deviceName}!`,
  };
}

export function printTestCouponViaRawBt(storeName?: string): boolean {
  const cfg = loadThermalPrinterConfig();
  const bytes = buildPrinterTestPageEscPos(cfg, storeName);
  return sendEscPosViaRawBt(bytes);
}
