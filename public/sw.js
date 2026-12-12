/* CardPerk 3-tier incremental Service Worker.
 *
 * Cache tiers:
 * 1. Shell cache (`cardperk-shell-v1`): Network-First for index.html / navigations.
 * 2. Immutable chunk cache (`cardperk-chunks-v1`): Cache-First forever for hashed JS/CSS chunks.
 * 3. Persistent media cache (`cardperk-media-v1`): Cache-First forever across code-only deploys;
 *    only changed media hashes reported by version.json are re-fetched during SYNC_DELTA.
 *
 * `version.json` is NEVER cached.
 */

const SHELL_CACHE = 'cardperk-shell-v1';
const CHUNKS_CACHE = 'cardperk-chunks-v1';
const MEDIA_CACHE = 'cardperk-media-v1';
const META_CACHE = 'cardperk-meta-v1';
const META_HASHES_KEY = new URL('__cardperk_asset_hashes__.json', self.registration.scope).href;

const HASHED_CHUNK_RE = /\/assets\/[^/]+-[A-Za-z0-9_-]{6,}\.(js|css)$/;
const MEDIA_EXT_RE = /\.(webp|avif|png|jpe?g|svg|ico|gif|woff2?|ogg|m4a|mp3)$/i;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  const allowedCaches = new Set([SHELL_CACHE, CHUNKS_CACHE, MEDIA_CACHE, META_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !allowedCaches.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  // Never cache version.json so updates are detected immediately.
  if (url.pathname.endsWith('/version.json') || url.pathname === '/version.json') {
    event.respondWith(fetch(request, { cache: 'no-store' }));
    return;
  }

  // Tier 1: Shell / navigation requests -> Network-First with cache fallback.
  if (request.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html')) {
    event.respondWith(networkFirst(request, SHELL_CACHE));
    return;
  }

  // Tier 2: Content-hashed JS/CSS chunks -> Cache-First forever.
  if (HASHED_CHUNK_RE.test(url.pathname)) {
    event.respondWith(cacheFirst(request, CHUNKS_CACHE));
    return;
  }

  // Tier 3: Persistent static media -> Cache-First across code-only updates.
  if (MEDIA_EXT_RE.test(url.pathname)) {
    event.respondWith(cacheFirst(request, MEDIA_CACHE));
  }
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || data.type !== 'SYNC_DELTA') {
    return;
  }

  const replyPort = event.ports && event.ports[0];
  event.waitUntil(
    syncDelta(data.payload)
      .then((result) => {
        if (replyPort) {
          replyPort.postMessage({ ok: true, result });
        }
      })
      .catch((err) => {
        if (replyPort) {
          replyPort.postMessage({ ok: false, error: String(err) });
        }
      }),
  );
});

async function networkFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response && response.ok) {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) {
      return cached;
    }
    throw err;
  }
}

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) {
    return cached;
  }
  const response = await fetch(request);
  if (response && response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}

async function readStoredAssetHashes() {
  const metaCache = await caches.open(META_CACHE);
  const response = await metaCache.match(META_HASHES_KEY);
  if (!response) {
    return {};
  }
  try {
    return await response.json();
  } catch {
    return {};
  }
}

async function writeStoredAssetHashes(hashes) {
  const metaCache = await caches.open(META_CACHE);
  await metaCache.put(
    META_HASHES_KEY,
    new Response(JSON.stringify(hashes), {
      headers: { 'Content-Type': 'application/json' },
    }),
  );
}

function extractHashedAssetsFromHtml(html, baseUrl) {
  const urls = new Set();
  const attrRe = /(?:src|href)=["']([^"']*\/assets\/[^"']+-[A-Za-z0-9_-]{6,}\.(?:js|css))["']/g;
  let match = attrRe.exec(html);
  while (match !== null) {
    urls.add(new URL(match[1], baseUrl).href);
    match = attrRe.exec(html);
  }
  return Array.from(urls);
}

async function syncDelta(manifest) {
  const scopeUrl = self.registration.scope;
  const shellCache = await caches.open(SHELL_CACHE);
  const chunksCache = await caches.open(CHUNKS_CACHE);
  const mediaCache = await caches.open(MEDIA_CACHE);

  // 1. Pre-fetch updated index.html (bypassing HTTP disk cache) and warm only missing hashed chunks.
  const indexUrl = new URL('index.html', scopeUrl).href;
  const htmlResponse = await fetch(indexUrl, { cache: 'reload' });
  let warmedChunks = 0;

  if (htmlResponse.ok) {
    const htmlText = await htmlResponse.clone().text();
    await shellCache.put(indexUrl, htmlResponse.clone());
    await shellCache.put(scopeUrl, htmlResponse.clone());

    const chunkUrls = extractHashedAssetsFromHtml(htmlText, scopeUrl);
    for (const chunkUrl of chunkUrls) {
      const existing = await chunksCache.match(chunkUrl);
      if (!existing) {
        const res = await fetch(chunkUrl);
        if (res.ok) {
          await chunksCache.put(chunkUrl, res);
          warmedChunks += 1;
        }
      }
    }
  }

  // 2. Diff media asset hashes and update/delete only changed/removed files.
  const remoteHashes = (manifest && manifest.assetHashes) || {};
  const previousHashes = await readStoredAssetHashes();
  let updatedMedia = 0;
  let removedMedia = 0;

  for (const [relPath, hash] of Object.entries(remoteHashes)) {
    if (previousHashes[relPath] !== hash) {
      const mediaUrl = new URL(relPath, scopeUrl).href;
      const res = await fetch(mediaUrl, { cache: 'reload' });
      if (res.ok) {
        await mediaCache.put(mediaUrl, res);
        updatedMedia += 1;
      }
    }
  }

  for (const relPath of Object.keys(previousHashes)) {
    if (!(relPath in remoteHashes)) {
      const mediaUrl = new URL(relPath, scopeUrl).href;
      await mediaCache.delete(mediaUrl);
      removedMedia += 1;
    }
  }

  await writeStoredAssetHashes(remoteHashes);

  return { warmedChunks, updatedMedia, removedMedia };
}
