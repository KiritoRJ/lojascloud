import path from 'path';
import fs from 'fs';
import { execSync } from 'child_process';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

function resolveBuildMeta(isBuild: boolean) {
  const builtAt = new Date().toISOString();
  const baseMinor = '2.1';

  let commitSha = (
    process.env.GITHUB_SHA ||
    process.env.VERCEL_GIT_COMMIT_SHA ||
    process.env.COMMIT_REF ||
    ''
  ).trim().slice(0, 7);

  if (isBuild && !commitSha) {
    try {
      commitSha = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim()
        .slice(0, 7);
    } catch {
      commitSha = '';
    }
  }

  let patchNumber = (process.env.GITHUB_RUN_NUMBER || '').trim();
  if (isBuild && !patchNumber) {
    try {
      const count = execSync('git rev-list --count HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
      if (/^\d+$/.test(count)) {
        patchNumber = count;
      }
    } catch {
      // ignore if .git is not present
    }
  }

  let version: string;
  if (patchNumber) {
    version = `${baseMinor}.${patchNumber}`;
  } else {
    const d = new Date(builtAt);
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${String(d.getUTCFullYear()).slice(-2)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}.${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}`;
    version = `${baseMinor}.${stamp}`;
  }

  const buildId = `${version}${commitSha ? `-${commitSha}` : ''}-${builtAt}`;
  return { version, commitSha, builtAt, buildId };
}

export default defineConfig(({ command }) => {
    const isBuild = command === 'build';
    const buildMeta = resolveBuildMeta(isBuild);

    const versionManifestPlugin = {
      name: 'lojas-cloud-version-manifest',
      configureServer(server: any) {
        server.middlewares.use('/version.json', (_req: any, res: any) => {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          res.end(JSON.stringify(buildMeta));
        });
      },
      generateBundle(this: any) {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify(buildMeta, null, 2),
        });
      },
    };

    const legacyPublicVersion = path.resolve(__dirname, 'public', 'version.json');
    if (fs.existsSync(legacyPublicVersion)) {
      try { fs.unlinkSync(legacyPublicVersion); } catch {}
    }

    return {
      base: '/',
      define: {
        __APP_VERSION__: JSON.stringify(buildMeta.version),
        __APP_BUILD_ID__: JSON.stringify(buildMeta.buildId),
        __APP_BUILT_AT__: JSON.stringify(buildMeta.builtAt),
        __APP_COMMIT__: JSON.stringify(buildMeta.commitSha),
      },
      optimizeDeps: {
        entries: ['index.html'],
      },
      server: {
        port: 3000,
        host: '0.0.0.0',
        hmr: false,
        proxy: {},
        watch: {
          ignored: ['**/dist/**', '**/dist-server/**', '**/release/**', '**/app/**', '**/dev-dist/**'],
        },
      },
      plugins: [
        react(),
        versionManifestPlugin,
        VitePWA({
          registerType: 'autoUpdate',
          injectRegister: null, // Disable auto injection, we handle it in index.tsx
          includeAssets: ['icon.svg'],
          strategies: 'generateSW',
          filename: 'sw.js',
          workbox: {
            globPatterns: ['**/*.{js,css,html,png,svg,ico}'],
            cleanupOutdatedCaches: true,
            clientsClaim: true,
            skipWaiting: true,
            navigateFallback: 'index.html',
            maximumFileSizeToCacheInBytes: 30 * 1024 * 1024, // 30MB
          },
          manifest: {
            name: 'Lojas Cloud',
            short_name: 'Lojas Cloud',
            description: 'Sistema de Gestão lojas profissional',
            theme_color: '#2563eb',
            background_color: '#ffffff',
            display: 'standalone',
            orientation: 'portrait',
            start_url: '/',
            scope: '/',
            id: '/',
            icons: [
              {
                src: 'icon.svg',
                sizes: '192x192',
                type: 'image/svg+xml',
                purpose: 'any'
              },
              {
                src: 'icon.svg',
                sizes: '512x512',
                type: 'image/svg+xml',
                purpose: 'any'
              },
              {
                src: 'icon.svg',
                sizes: '512x512',
                type: 'image/svg+xml',
                purpose: 'maskable'
              }
            ]
          },
          devOptions: {
            enabled: false,
          }
        })
      ],

      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
