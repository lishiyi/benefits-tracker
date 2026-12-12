import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

function resolveBasePath(rawBase?: string): string {
  const trimmed = rawBase?.trim();
  if (!trimmed) {
    return './';
  }
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

function getShortGitSha(): string {
  try {
    return execSync('git rev-parse --short=8 HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
  } catch {
    return 'local';
  }
}

function collectPublicAssetHashes(publicAssetsDir: string): Record<string, string> {
  const hashes: Record<string, string> = {};

  function walk(dir: string): void {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }

    for (const entry of entries.sort()) {
      const fullPath = join(dir, entry);
      const stats = statSync(fullPath);
      if (stats.isDirectory()) {
        walk(fullPath);
      } else if (stats.isFile()) {
        const relPath = `assets/${relative(publicAssetsDir, fullPath).replace(/\\/g, '/')}`;
        const digest = createHash('sha256').update(readFileSync(fullPath)).digest('hex').slice(0, 8);
        hashes[relPath] = digest;
      }
    }
  }

  walk(publicAssetsDir);
  return hashes;
}

function emitVersionManifestPlugin(buildId: string, builtAt: string): Plugin {
  let publicDir = '';

  return {
    name: 'cardperk-version-manifest',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle() {
      const assetHashes = collectPublicAssetHashes(join(publicDir, 'assets'));
      const manifest = {
        buildId,
        builtAt,
        assetHashes,
      };
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: `${JSON.stringify(manifest, null, 2)}\n`,
      });
    },
  };
}

const base = resolveBasePath(process.env.VITE_BASE_PATH);
const appBuiltAt = new Date().toISOString();
const appBuildId = `${getShortGitSha()}-${Date.now().toString(36)}`;

export default defineConfig({
  // Supports VITE_BASE_PATH (e.g. /benefits-tracker/) while defaulting to './'
  // so static assets load cleanly on GitHub Pages subpaths and local previews.
  base,
  define: {
    __APP_BUILD_ID__: JSON.stringify(appBuildId),
    __APP_BUILT_AT__: JSON.stringify(appBuiltAt),
  },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'public',
      filename: 'sw.js',
      injectRegister: null,
      injectManifest: {
        injectionPoint: undefined,
      },
      manifest: {
        name: 'CardPerk',
        short_name: 'CardPerk',
        description: '信用卡周期福利与卡券有效期雷达',
        theme_color: '#0f172a',
        background_color: '#f8fafc',
        display: 'standalone',
        start_url: './',
        scope: './',
        icons: [
          {
            src: './assets/pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: './assets/apple-touch-icon.png',
            sizes: '180x180',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: './assets/pwa-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: './assets/pwa-maskable-icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'maskable',
          },
        ],
      },
    }),
    emitVersionManifestPlugin(appBuildId, appBuiltAt),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/react/') || id.includes('node_modules/react-dom/')) {
            return 'vendor-react';
          }
          if (id.includes('node_modules/lucide-react/')) {
            return 'vendor-icons';
          }
          if (id.includes('/src/data/cardPresets')) {
            return 'data-presets';
          }
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
