
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { registerSW } from 'virtual:pwa-register';
import { registerLocale, setDefaultLocale } from 'react-datepicker';
import { ptBR } from 'date-fns/locale/pt-BR';

registerLocale('pt-BR', ptBR);
setDefaultLocale('pt-BR');

// No APK Android nativo (WebView), o cache offline é gerenciado nativamente; Service Worker antigo trava atualizações de layout
const isNativeAndroidWebView =
  typeof window !== 'undefined' && Boolean((window as any).AndroidBridge);

// No Electron Desktop (Windows), diálogos JS nativos (alert/confirm/prompt) e impressão
// podem travar o foco de teclado do WebView. Roteia para diálogos nativos e restaura o foco.
// Também garante que ao abrir a versão PC o usuário precise logar novamente e que sessões
// remanescentes de fechamento forçado sejam desconectadas imediatamente.
if (typeof window !== 'undefined' && (window as any).lojasCloudDesktop?.isDesktop) {
  const desktop = (window as any).lojasCloudDesktop;
  try {
    const bootId = typeof desktop.bootId === 'string' ? desktop.bootId : '';
    const prevBootId = localStorage.getItem('lc_desktop_boot_id');
    const isFreshDesktopLaunch = bootId
      ? prevBootId !== bootId
      : sessionStorage.getItem('lc_desktop_session_active') !== '1';

    if (isFreshDesktopLaunch) {
      try {
        const rawSession = localStorage.getItem('session_pro');
        const deviceId = localStorage.getItem('device_id') || '';
        if (rawSession && deviceId) {
          const parsed = JSON.parse(rawSession);
          if (parsed?.tenantId) {
            fetch('/api/pos/terminal-leave', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ tenantId: parsed.tenantId, machineId: deviceId }),
              keepalive: true,
            }).catch(() => {});
          }
        }
      } catch (_) {}

      localStorage.removeItem('session_pro');
      localStorage.removeItem('currentUser_pro');
      localStorage.removeItem('cached_current_reseller');
      if (bootId) {
        localStorage.setItem('lc_desktop_boot_id', bootId);
      }
      sessionStorage.setItem('lc_desktop_session_active', '1');
    }
  } catch (_) {}
  const restoreInputFocus = (prevEl: Element | null, hard = false) => {
    try {
      desktop.refocusWindow?.(hard);
      window.focus();
      if (prevEl && prevEl instanceof HTMLElement && prevEl.isConnected && typeof prevEl.focus === 'function') {
        prevEl.focus({ preventScroll: true });
      }
    } catch (_) {}
  };

  if (typeof desktop.alertSync === 'function') {
    window.alert = (message?: any) => {
      const prevEl = document.activeElement;
      desktop.alertSync(message == null ? '' : String(message));
      setTimeout(() => restoreInputFocus(prevEl, false), 0);
    };
  }

  if (typeof desktop.confirmSync === 'function') {
    window.confirm = (message?: string) => {
      const prevEl = document.activeElement;
      const result = Boolean(desktop.confirmSync(message == null ? '' : String(message)));
      setTimeout(() => restoreInputFocus(prevEl, false), 0);
      return result;
    };
  }

  const origPrompt = window.prompt.bind(window);
  window.prompt = (message?: string, defaultValue?: string) => {
    const prevEl = document.activeElement;
    const res = origPrompt(message, defaultValue);
    setTimeout(() => restoreInputFocus(prevEl, true), 10);
    return res;
  };

  const origPrint = window.print.bind(window);
  window.print = () => {
    const prevEl = document.activeElement;
    origPrint();
    setTimeout(() => restoreInputFocus(prevEl, true), 50);
  };
  window.addEventListener('afterprint', () => restoreInputFocus(document.activeElement, true));

  document.addEventListener('mousedown', (ev) => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;
    const editable = target.closest('input, textarea, select, [contenteditable="true"]') as HTMLElement | null;
    if (!editable) return;
    if (!document.hasFocus()) {
      desktop.refocusWindow?.(true);
      window.focus();
      setTimeout(() => {
        try {
          editable.focus({ preventScroll: true });
        } catch (_) {}
      }, 0);
    }
  }, true);
}

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && window.self === window.top) {
  if (isNativeAndroidWebView) {
    try {
      navigator.serviceWorker.getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
      if (window.caches && caches.keys) {
        caches.keys()
          .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
          .catch(() => {});
      }
    } catch (_) {}
  } else {
    try {
      registerSW({
        onNeedRefresh() {
          console.log('PWA: Novo conteúdo disponível, por favor atualize.');
        },
        onOfflineReady() {
          console.log('PWA: Aplicativo pronto para uso offline.');
        },
        onRegistered(r) {
          console.log('PWA: Service Worker registrado com sucesso (virtual):', r);
        },
        onRegisterError(error) {
          console.warn('PWA: Aviso ao registrar Service Worker (virtual):', error);
        }
      });
    } catch (err) {
      console.warn('PWA: Registro ignorado no ambiente atual:', err);
    }
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);

// Garantir a remoção imediata do loader assim que a árvore do React começa a renderizar
const loader = document.getElementById('app-loader');
if (loader) {
  loader.style.opacity = '0';
  setTimeout(() => {
    try {
      loader.remove();
    } catch (_) {}
  }, 350);
}
