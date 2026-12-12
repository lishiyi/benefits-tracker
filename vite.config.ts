import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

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

function emitVersionManifestPlugin(): Plugin {
  const builtAt = new Date().toISOString();
  const buildId = `${getShortGitSha()}-${Date.now().toString(36)}`;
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

export default defineConfig({
  // Relative base ensures assets work both on GitHub Pages subpaths (/benefits-tracker/)
  // and local preview servers without environment-specific configuration.
  base: './',
  plugins: [react(), tailwindcss(), emitVersionManifestPlugin()],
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
