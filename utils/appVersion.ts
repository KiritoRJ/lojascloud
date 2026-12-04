export const APP_VERSION: string =
  typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '2.1.0';

export const APP_BUILD_ID: string =
  typeof __APP_BUILD_ID__ !== 'undefined' && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : '';

export const APP_BUILT_AT: string =
  typeof __APP_BUILT_AT__ !== 'undefined' && __APP_BUILT_AT__ ? __APP_BUILT_AT__ : '';

export interface UpdateCheckResult {
  ok: boolean;
  hasUpdate: boolean;
  currentVersion: string;
  remoteVersion?: string;
  remoteBuildId?: string;
  remoteBuiltAt?: string;
  source?: string;
  needsConfig?: boolean;
  error?: string;
}

export async function checkAvailableUpdate(options?: {
  repo?: string;
  branch?: string;
}): Promise<UpdateCheckResult> {
  const currentVersion = APP_VERSION;
  const currentBuildId = APP_BUILD_ID;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ok: false, hasUpdate: false, currentVersion, error: 'offline' };
  }

  // 1. Windows Electron Desktop
  const desktop = typeof window !== 'undefined' ? (window as any).lojasCloudDesktop : null;
  if (desktop?.checkUpdate) {
    try {
      const res = await desktop.checkUpdate(currentVersion, currentBuildId);
      return {
        ok: Boolean(res?.ok),
        hasUpdate: Boolean(res?.hasUpdate),
        currentVersion,
        remoteVersion: res?.remoteVersion || undefined,
        remoteBuildId: res?.remoteBuildId || undefined,
        remoteBuiltAt: res?.remoteBuiltAt || undefined,
        source: res?.source,
        error: res?.error,
      };
    } catch (err: any) {
      return { ok: false, hasUpdate: false, currentVersion, error: err?.message || 'Erro ao verificar atualização' };
    }
  }

  // 2. Android APK (GitHub branch OTA bridge + fallback direto via HTTPS CORS)
  const androidBridge = typeof window !== 'undefined' ? (window as any).AndroidBridge : null;
  if (androidBridge) {
    let cfgRepo = (options?.repo || '').trim();
    let cfgBranch = (options?.branch || '').trim();
    try {
      if ((!cfgRepo || !cfgBranch) && androidBridge.getUpdateConfig) {
        const parsed = JSON.parse(androidBridge.getUpdateConfig());
        if (!cfgRepo && parsed?.githubRepo) cfgRepo = String(parsed.githubRepo).trim();
        if (!cfgBranch && parsed?.githubBranch) cfgBranch = String(parsed.githubBranch).trim();
      }
    } catch {
      // ignore
    }
    if (!cfgRepo) cfgRepo = 'KiritoRJ/lojascloud';
    if (!cfgBranch) cfgBranch = 'desktop-dist';

    if (androidBridge.checkGithubUpdate) {
      const bridgeRes = await new Promise<UpdateCheckResult>((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve({ ok: false, hasUpdate: false, currentVersion, error: 'Tempo esgotado ao verificar GitHub' });
          }
        }, 12000);

        (window as any).__onAndroidUpdateCheck = (res: any) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          try {
            delete (window as any).__onAndroidUpdateCheck;
          } catch {
            (window as any).__onAndroidUpdateCheck = undefined;
          }
          resolve({
            ok: Boolean(res?.ok),
            hasUpdate: Boolean(res?.hasUpdate),
            currentVersion,
            remoteVersion: res?.remoteVersion || undefined,
            remoteBuildId: res?.remoteBuildId || undefined,
            remoteBuiltAt: res?.remoteBuiltAt || undefined,
            source: res?.repo ? `${res.repo}@${res.branch || cfgBranch}` : `${cfgRepo}@${cfgBranch}`,
            needsConfig: Boolean(res?.needsConfig),
            error: res?.error,
          });
        };

        try {
          androidBridge.checkGithubUpdate(
            cfgRepo,
            cfgBranch,
            '',
            currentVersion,
            currentBuildId
          );
        } catch (err: any) {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve({ ok: false, hasUpdate: false, currentVersion, error: err?.message });
          }
        }
      });

      if (bridgeRes.ok || bridgeRes.needsConfig) {
        return bridgeRes;
      }
    }

    // Fallback via fetch direto para raw.githubusercontent.com (útil em APKs antigos sem checkGithubUpdate ou se o bridge falhar)
    try {
      const cleanRepo = cfgRepo
        .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
        .replace(/\.git$/i, '')
        .replace(/\/+$/, '');
      const resp = await fetch(
        `https://raw.githubusercontent.com/${cleanRepo}/${cfgBranch}/version.json?t=${Date.now()}`,
        { cache: 'no-store' }
      );
      if (resp.ok) {
        const data = await resp.json();
        const remoteVersion = String(data?.version || '').trim();
        const remoteBuildId = String(data?.buildId || '').trim();
        const hasUpdate = Boolean(
          (remoteVersion && remoteVersion !== currentVersion) ||
          (remoteBuildId && currentBuildId && remoteBuildId !== currentBuildId)
        );
        return {
          ok: true,
          hasUpdate,
          currentVersion,
          remoteVersion: remoteVersion || undefined,
          remoteBuildId: remoteBuildId || undefined,
          remoteBuiltAt: data?.builtAt || undefined,
          source: `${cleanRepo}@${cfgBranch}`,
        };
      }
    } catch {
      // prossegue para verificação web
    }
  }

  // 3. Web / PWA
  try {
    const resp = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (resp.ok) {
      const ct = resp.headers.get('content-type') || '';
      if (ct.includes('application/json') || ct.includes('text/plain')) {
        const data = await resp.json();
        const remoteVersion = String(data?.version || '').trim();
        const remoteBuildId = String(data?.buildId || '').trim();
        const hasUpdate = Boolean(
          (remoteVersion && remoteVersion !== currentVersion) ||
          (remoteBuildId && currentBuildId && remoteBuildId !== currentBuildId)
        );
        return {
          ok: true,
          hasUpdate,
          currentVersion,
          remoteVersion: remoteVersion || undefined,
          remoteBuildId: remoteBuildId || undefined,
          remoteBuiltAt: data?.builtAt || undefined,
          source: 'web',
        };
      }
    }
  } catch {
    // ignore
  }

  // Fallback: check Service Worker waiting registration
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      for (const reg of regs) {
        await reg.update().catch(() => {});
        if (reg.waiting) {
          return {
            ok: true,
            hasUpdate: true,
            currentVersion,
            remoteVersion: 'Nova versão',
            source: 'sw',
          };
        }
      }
    } catch {
      // ignore
    }
  }

  return { ok: true, hasUpdate: false, currentVersion, remoteVersion: currentVersion };
}
