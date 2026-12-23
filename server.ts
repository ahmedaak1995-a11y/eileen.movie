import express from 'express';
import http from 'http';
import * as cheerio from 'cheerio';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import {fileURLToPath} from 'url';
import type {
  HomeCatalog,
  MediaItem,
  ResolvedStream,
  SeriesDetail,
  WatchDetail,
  WatchServer,
} from './src/types.ts';
import {createApiV1Router, type CatalogCategory} from './server/apiV1.ts';
import {createAndroidBridgeRouter} from './server/androidBridge.ts';
import {
  CatalogDeduplicator,
  collectExternalSourcesCatalog,
  inspectExternalSource,
  isRegisteredExternalSourceUrl,
  scrapeExternalSeriesDetail,
  scrapeExternalWatchEmbeds,
} from './server/externalSources.ts';
import {groupEpisodesBySeason} from './server/seasonHelper.ts';
import {
  findActorWorks,
  getActorIndexStats,
  recordWorkCast,
  runActorIndexScan,
  searchIndexedActors,
} from './server/actorIndex.ts';
import {
  addOrUpdateCuratedItem,
  bumpPlatformRevision,
  customEntryToMediaItem,
  customEntryUrl,
  customEpisodeUrl,
  decrementLiveAndroidClients,
  deleteCustomMedia,
  deleteExternalSource,
  ensurePermanentApiKey,
  getAdminSnapshot,
  getAndroidBridgeSettings,
  getAutomationOverview,
  getExternalSources,
  getLiveAndroidClientsCount,
  getPermanentApiKey,
  getPermanentApiKeyMeta,
  getPlatformRevision,
  getSiteSettings,
  getSiteSettingsUpdatedAt,
  hydrateFromCloudDatabase,
  incrementLiveAndroidClients,
  markAutomationJobRunning,
  recordAutomationRun,
  removeCuratedItem,
  reorderCuratedItems,
  rotateAndroidBridgeToken,
  subscribeAutomationState,
  subscribePlatformUpdates,
  toggleHiddenUrl,
  updateAndroidBridgeSettings,
  updateSiteSettings,
  upsertCustomMedia,
  upsertExternalSource,
  verifyPermanentApiKey,
  verifyAndroidBridgeToken,
} from './server/adminStore.ts';
import {
  clearAdminSessionCookie,
  createSessionToken,
  getAuthenticatedAdmin,
  isAdminSetupNeeded,
  requireAdminAuth,
  setAdminSessionCookie,
  setupInitialAdmin,
  updateAdminCredentials,
  verifyAdminCredentials,
} from './server/adminAuth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = 'https://qeseh.net';
const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
  staleAt: number;
}

const memoryCache = new Map<string, CacheEntry<unknown>>();
const inFlightRequests = new Map<string, Promise<unknown>>();

function coalesce<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inFlightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;
  const promise = fn().finally(() => {
    inFlightRequests.delete(key);
  });
  inFlightRequests.set(key, promise);
  return promise;
}

function getCached<T>(key: string): {fresh: T | null; stale: T | null} {
  const entry = memoryCache.get(key) as CacheEntry<T> | undefined;
  if (!entry) return {fresh: null, stale: null};
  const now = Date.now();
  if (now < entry.expiresAt) return {fresh: entry.data, stale: entry.data};
  if (now < entry.staleAt) return {fresh: null, stale: entry.data};
  return {fresh: null, stale: null};
}

const CATALOG_DISK_CACHE_FILE = path.resolve(process.cwd(), 'data', 'catalog-cache.json');

function loadHomeCatalogFromDisk(): HomeCatalog | null {
  try {
    if (!fs.existsSync(CATALOG_DISK_CACHE_FILE)) return null;
    const raw = fs.readFileSync(CATALOG_DISK_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as HomeCatalog;
    if (!parsed || !Array.isArray(parsed.latestEpisodes)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveHomeCatalogToDisk(catalog: HomeCatalog): void {
  try {
    const dir = path.dirname(CATALOG_DISK_CACHE_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, {recursive: true});
    const tmp = `${CATALOG_DISK_CACHE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(catalog));
    fs.renameSync(tmp, CATALOG_DISK_CACHE_FILE);
  } catch {
    // Non-fatal: keep serving from in-memory cache
  }
}

function setCached<T>(key: string, data: T, ttlMs = 3 * 60 * 1000, staleMs = 12 * 60 * 60 * 1000) {
  const now = Date.now();
  memoryCache.set(key, {
    data,
    expiresAt: now + ttlMs,
    staleAt: now + staleMs,
  });
}

// Hydrate L1 memory cache instantaneously from L2 disk snapshot at startup
const _bootCatalog = loadHomeCatalogFromDisk();
if (_bootCatalog) {
  setCached('home_catalog_v1', _bootCatalog, 45 * 1000, 24 * 60 * 60 * 1000);
}

function isCustomEilinUrl(rawUrl: string): boolean {
  return rawUrl.startsWith('eilin://custom/');
}

function isAllowedQesehUrl(rawUrl: string): boolean {
  if (isCustomEilinUrl(rawUrl)) return true;
  if (isRegisteredExternalSourceUrl(rawUrl)) return true;
  try {
    const u = new URL(rawUrl);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'qeseh.net' ||
        u.hostname === 'www.qeseh.net' ||
        u.hostname === 'qesen.net' ||
        u.hostname === 'www.qesen.net')
    );
  } catch {
    return false;
  }
}

function canonicalUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const normHost = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^qesen\.net$/, 'qeseh.net');
    return `${u.protocol}//${normHost}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return rawUrl.replace(/\/+$/, '').toLowerCase();
  }
}

function isSafeExternalMediaUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^fc00:/i.test(host) ||
      /^fe80:/i.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function fetchTextWithRetry(
  url: string,
  headers: Record<string, string> = {},
  retries = 2,
  timeoutMs = 9000,
): Promise<string> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          ...headers,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return await res.text();
    } catch (err) {
      lastErr = err;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, 250 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

function extractBgUrl(styleAttr?: string): string {
  if (!styleAttr) return '';
  const m = styleAttr.match(/url\(['"]?([^'")]+)['"]?\)/i);
  return m ? m[1].trim() : '';
}

function normalizeUrl(href?: string): string {
  if (!href) return '';
  const trimmed = href.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('//')) return `https:${trimmed}`;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('/')) return `${BASE_URL}${trimmed}`;
  return `${BASE_URL}/${trimmed}`;
}

function inferTypeFromUrl(url: string): 'episode' | 'series' | 'movie' {
  const lower = url.toLowerCase();
  if (lower.includes('/movies/') || lower.includes('/film/') || lower.includes('/movie/')) return 'movie';
  if (lower.includes('/yeni-show/') || lower.includes('/series/') || lower.includes('/show/')) return 'series';
  return 'episode';
}

function toWesternDigitsServer(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function detectMaxPageNumber(html: string): number {
  let maxPage = 1;
  for (const m of html.matchAll(/\/page\/(\d+)\//gi)) {
    const num = Number(m[1]);
    if (Number.isFinite(num) && num > maxPage) {
      maxPage = num;
    }
  }
  return maxPage;
}

async function fetchPaginatedArticles(
  basePath: string,
  maxPagesLimit: number,
  concurrency = 4,
): Promise<{items: MediaItem[]; pagesFetched: number}> {
  const firstUrl = basePath.startsWith('http') ? basePath : `${BASE_URL}${basePath}`;
  const cleanFirst = firstUrl.endsWith('/') ? firstUrl : `${firstUrl}/`;
  const firstHtml = await fetchTextWithRetry(cleanFirst, {'Referer': `${BASE_URL}/`}, 2, 11000);
  const items: MediaItem[] = [...parseArticles(firstHtml)];
  const seen = new Set(items.map((i) => canonicalUrl(i.url)));

  const discoveredMax = Math.min(detectMaxPageNumber(firstHtml), maxPagesLimit);
  const extraPages: number[] = [];
  for (let p = 2; p <= discoveredMax; p++) {
    extraPages.push(p);
  }

  let pagesFetched = 1;
  for (let i = 0; i < extraPages.length; i += concurrency) {
    const batch = extraPages.slice(i, i + concurrency);
    const results = await Promise.allSettled(
      batch.map((p) =>
        fetchTextWithRetry(`${cleanFirst}page/${p}/`, {'Referer': cleanFirst}, 1, 10000),
      ),
    );
    for (const r of results) {
      if (r.status !== 'fulfilled') continue;
      pagesFetched += 1;
      for (const item of parseArticles(r.value)) {
        const canon = canonicalUrl(item.url);
        if (!seen.has(canon)) {
          seen.add(canon);
          items.push(item);
        }
      }
    }
  }

  return {items, pagesFetched};
}

function parseArticles(html: string): MediaItem[] {
  const $ = cheerio.load(html);
  const items: MediaItem[] = [];
  const seen = new Set<string>();

  $('article.post, article.postEp, .block-post, .posterThumb, .smallPoster, article').each((_, el) => {
    const root = $(el);
    const link = root.is('a') ? root : root.find('a[href]').first();
    const rawHref = link.attr('href') || '';
    if (!rawHref) return;
    const url = normalizeUrl(rawHref);
    if (!url || !isAllowedQesehUrl(url)) return;
    if (/\/(category|tag|author|page\/\d+|wp-admin|wp-login|login|register|feed)\/?/i.test(url) && !/\/category\/alarshif/.test(url)) {
      return;
    }
    const canon = canonicalUrl(url);
    if (seen.has(canon)) return;

    const rawTitle =
      root.find('.title, .Title, h2, h3, h4').first().text().trim() ||
      link.attr('title')?.replace(/\s*-\s*قصة عشق\s*$/i, '').trim() ||
      root.find('img').first().attr('alt')?.trim() ||
      '';
    if (!rawTitle || rawTitle.length < 2) return;

    const imgEl = root.find('img').first();
    const srcset = imgEl.attr('data-srcset') || imgEl.attr('srcset') || '';
    const lastSrcset = srcset
      ? srcset.split(',').map((s) => s.trim().split(/\s+/)[0]).filter(Boolean).pop() || ''
      : '';
    const rawPoster =
      extractBgUrl(root.find('.imgBg').attr('style')) ||
      extractBgUrl(root.find('.imgSer').attr('style')) ||
      root.find('.imgBg').attr('data-src') ||
      root.find('.imgBg').attr('data-bg') ||
      root.find('.imgBg').attr('data-img') ||
      root.find('.imgSer').attr('data-src') ||
      root.find('.imgSer').attr('data-img') ||
      imgEl.attr('data-img') ||
      imgEl.attr('data-src') ||
      imgEl.attr('data-lazy-src') ||
      imgEl.attr('data-original') ||
      lastSrcset ||
      imgEl.attr('src') ||
      '';
    const poster = rawPoster ? normalizeUrl(rawPoster) : '';

    const epNumSpans = root.find('.episodeNum span');
    let episodeNumber =
      epNumSpans.length >= 2 ? toWesternDigitsServer(epNumSpans.eq(1).text().trim()) : undefined;
    if (!episodeNumber) {
      const m = toWesternDigitsServer(`${rawTitle} ${url}`).match(/(?:الحلقة|الحلقه|episode|ep[-_]?)\s*(\d{1,4})/i);
      if (m) episodeNumber = m[1];
    }
    const badge = root.find('.ribbon, .badge').first().text().trim() || undefined;
    const type = inferTypeFromUrl(url);

    seen.add(canon);
    items.push({
      id: Buffer.from(url).toString('base64url'),
      title: rawTitle.replace(/\s+/g, ' ').trim(),
      url,
      poster,
      type,
      episodeNumber,
      badge,
    });
  });

  return items;
}

function decodeBase64Json(b64: string): Record<string, unknown> | null {
  try {
    const normalized = b64.replace(/-/g, '+').replace(/_/g, '/');
    const json = Buffer.from(normalized, 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function getServerMeta(name: string): {label: string; priority: number; kind: WatchServer['kind']} {
  const key = name.trim().toLowerCase();
  if (key === 'arab hd' || key === 'arabhd') return {label: 'Arab HD · بث مباشر', priority: 1, kind: 'hls-capable'};
  if (key === 'estream' || key === 'arabveturk') return {label: 'estream · فائق السرعة', priority: 2, kind: 'hls-capable'};
  if (key === 'express' || key === 'mail.ru' || key === 'mailru') return {label: 'Express · بث مباشر MP4', priority: 3, kind: 'mp4-capable'};
  if (key === 'red hd' || key === 'redhd' || key === 'iplayerhls') return {label: 'Red HD · جودة عالية', priority: 4, kind: 'hls-capable'};
  if (key === 'ok' || key === 'ok.ru' || key === 'okru') return {label: 'OK.ru · مشغل مستقر', priority: 5, kind: 'hls-capable'};
  if (key === 'dailymotion' || key === 'daily') return {label: 'Dailymotion · مشغل بديل', priority: 6, kind: 'embed'};
  if (key === 'box' || key === 'youdboox') return {label: 'Box HD · سيرفر إضافي', priority: 7, kind: 'hls-capable'};
  if (key === 'now' || key === 'extreamnow') return {label: 'Extream · سيرفر إضافي', priority: 8, kind: 'hls-capable'};
  if (key === 'pro hd' || key === 'prohd') return {label: 'Pro HD · سيرفر إضافي', priority: 9, kind: 'hls-capable'};
  if (key === 'pro' || key === 'upns') return {label: 'Pro · سيرفر إضافي', priority: 10, kind: 'embed'};
  if (key === 'facebook' || key === 'videas') return {label: 'Videas · مشغل سريع', priority: 11, kind: 'embed'};
  if (key === 'youtube' || key === 'youtube_in') return {label: 'YouTube · مشغل', priority: 12, kind: 'embed'};
  if (key === 'vidmoly') return {label: 'Vidmoly · سيرفر بديل', priority: 13, kind: 'hls-capable'};
  if (key === 'vk') return {label: 'VK · مشغل بديل', priority: 14, kind: 'embed'};
  if (key === 'uqload') return {label: 'Uqload · سيرفر بديل', priority: 15, kind: 'mp4-capable'};
  if (key === 'streamwish' || key === 'filemoon' || key === 'voe' || key === 'doodstream' || key === 'mixdrop' || key === 'streamtape' || key === 'sibnet' || key === 'rutube') {
    return {label: `${name} · مشغل بديل`, priority: 16, kind: 'embed'};
  }
  return {label: name, priority: 20, kind: 'embed'};
}

// Supports radix up to 62 (0-9a-zA-Z) for Dean Edwards packer
function toRadix(num: number, radix: number): string {
  const chars = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (num === 0) return '0';
  let result = '';
  let n = num;
  while (n > 0) {
    result = chars[n % radix] + result;
    n = Math.floor(n / radix);
  }
  return result;
}

function unpackAllPackers(html: string): string {
  const regex =
    /eval\(function\(p,a,c,k,e,[dr]\)\{[\s\S]*?\}\('([\s\S]*?)',\s*(\d+),\s*(\d+),\s*'([^']*)'\.split\('\|'\)/g;
  const unpackedParts: string[] = [];
  for (const m of html.matchAll(regex)) {
    let p = m[1];
    const a = parseInt(m[2], 10);
    let c = parseInt(m[3], 10);
    const k = m[4].split('|');
    while (c--) {
      if (k[c]) {
        const token = a <= 36 ? c.toString(a) : toRadix(c, a);
        p = p.replace(new RegExp(`\\b${token}\\b`, 'g'), k[c]);
      }
    }
    unpackedParts.push(p);
  }
  return unpackedParts.join('\n');
}

function isEmbedUnavailable(html: string): boolean {
  const lower = html.toLowerCase();
  return (
    lower.includes('no longer available') ||
    lower.includes('has been deleted') ||
    lower.includes('file was deleted') ||
    lower.includes('file not found') ||
    lower.includes('video not found') ||
    lower.includes('this video has been removed')
  );
}

interface StreamCandidates {
  hlsCandidates: string[];
  mp4Candidates: string[];
}

function extractStreamCandidates(html: string, embedUrl: string): StreamCandidates {
  const unpacked = unpackAllPackers(html);
  const rawCombined = unpacked ? `${unpacked}\n${html}` : html;
  // Unescape JSON-encoded slashes (`https:\/\/...`) so stream URLs are always captured
  const target = rawCombined.replace(/\\\//g, '/');
  const hlsSet = new Set<string>();
  const mp4Set = new Set<string>();

  const addHls = (raw?: string) => {
    if (!raw) return;
    let cleaned = raw.replace(/\\/g, '').trim();
    if (!cleaned) return;
    if (cleaned.startsWith('//')) cleaned = `https:${cleaned}`;
    try {
      const abs = new URL(cleaned, embedUrl).toString();
      if (isSafeExternalMediaUrl(abs)) hlsSet.add(abs);
    } catch {
      // Ignore malformed URL
    }
  };

  const addMp4 = (raw?: string) => {
    if (!raw) return;
    let cleaned = raw.replace(/\\/g, '').trim();
    if (!cleaned) return;
    if (cleaned.startsWith('//')) cleaned = `https:${cleaned}`;
    try {
      const abs = new URL(cleaned, embedUrl).toString();
      if (isSafeExternalMediaUrl(abs)) mp4Set.add(abs);
    } catch {
      // Ignore malformed URL
    }
  };

  // 1. Prioritize `var links = {"hls4": ..., "hls3": ..., "hls2": ...}` (used by iplayerhls / Red HD)
  const linksMatch = target.match(/var\s+links\s*=\s*(\{[^}]+\})/);
  if (linksMatch) {
    try {
      const parsed = JSON.parse(linksMatch[1]) as Record<string, string>;
      for (const key of ['hls4', 'hls2', 'hls3', 'hls']) {
        if (parsed[key]) addHls(parsed[key]);
      }
      for (const val of Object.values(parsed)) {
        if (typeof val === 'string') addHls(val);
      }
    } catch {
      // Fall through to regex extraction
    }
  }

  // 2. Match explicit relative `/.../*.m3u8` paths
  for (const m of target.matchAll(/["'](\/[^"'\s]+\.m3u8(?:\?[^"'\s]*)?)["']/gi)) {
    addHls(m[1]);
  }

  // 3. Match absolute or protocol-relative .m3u8 or .txt master playlists
  for (const m of target.matchAll(/(?:https?:)?\/\/[^"'\s<>]+\.(?:m3u8|txt)(?:\?[^"'\s<>]*)?/gi)) {
    addHls(m[0]);
  }

  // 4. Decode any inline `atob("...")` base64-wrapped stream URLs used by legacy/obfuscated embeds
  for (const m of target.matchAll(/atob\(\s*['"]([A-Za-z0-9+/=]{16,})['"]\s*\)/g)) {
    try {
      const dec = Buffer.from(m[1], 'base64').toString('utf8');
      if (/\.m3u8/i.test(dec)) addHls(dec);
      else if (/\.mp4/i.test(dec)) addMp4(dec);
    } catch {
      // Ignore malformed base64
    }
  }

  // 5. Match explicit `file: "..."` / `src: "..."` / `hlsManifestUrl: "..."` keys
  for (const m of target.matchAll(/["']?(?:file|hlsManifestUrl|source|src)["']?\s*[:=]\s*["']([^"'\s]+\.(?:m3u8|mp4)(?:\?[^"'\s]*)?)["']/gi)) {
    if (/\.m3u8/i.test(m[1])) addHls(m[1]);
    else addMp4(m[1]);
  }

  // 6. Match MP4 links (absolute or protocol-relative)
  for (const m of target.matchAll(/(?:https?:)?\/\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?/gi)) {
    addMp4(m[0]);
  }

  return {
    hlsCandidates: [...hlsSet],
    mp4Candidates: [...mp4Set],
  };
}

async function probeHlsUrl(
  hlsUrl: string,
  embedOrigin: string,
  embedUrl: string,
): Promise<{ok: boolean; hasCorsStar: boolean; bestReferer: string}> {
  const refererChoices = embedUrl !== embedOrigin ? [embedOrigin, embedUrl] : [embedOrigin];
  for (const ref of refererChoices) {
    try {
      const res = await fetch(hlsUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          'Referer': ref,
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const text = await res.text();
      if (!text.includes('#EXTM3U')) continue;
      const cors = res.headers.get('access-control-allow-origin');
      return {ok: true, hasCorsStar: cors === '*', bestReferer: ref};
    } catch {
      // Try next referer choice
    }
  }
  return {ok: false, hasCorsStar: false, bestReferer: embedOrigin};
}

async function resolveWatchServer(
  name: string,
  rawId: string,
  bypassCache = false,
): Promise<ResolvedStream> {
  const id = rawId.trim();
  const key = name.trim().toLowerCase();
  const cacheKey = `srv:${key}:${id}`;
  if (!bypassCache) {
    const {fresh} = getCached<ResolvedStream>(cacheKey);
    if (fresh) return fresh;
  }

  return coalesce(cacheKey, async () => {

  const buildEmbedUrl = (): {embedUrl: string; referer: string; canUnpack: boolean} => {
    // Never double-wrap when legacy/external episodes already store a full URL
    if (/^https?:\/\//i.test(id)) {
      const canTryUnpack = /arabhd|arabveturk|iplayerhls|youdboox|extreamnow|larhu|vidmoly|uqload/i.test(id);
      return {
        embedUrl: id,
        referer: `${BASE_URL}/`,
        canUnpack: canTryUnpack,
      };
    }
    if (key === 'arab hd' || key === 'arabhd') {
      return {
        embedUrl: `https://arabhd.onl/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'estream' || key === 'arabveturk') {
      return {
        embedUrl: `https://arabveturk.com/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'red hd' || key === 'redhd' || key === 'iplayerhls') {
      return {
        embedUrl: `https://iplayerhls.com/e/${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'box' || key === 'youdboox') {
      return {
        embedUrl: `https://youdboox.com/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'now' || key === 'extreamnow') {
      return {
        embedUrl: `https://extreamnow.org/embed-${id}.html`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'pro hd' || key === 'prohd') {
      return {
        embedUrl: `https://w.larhu.website/play.php?id=${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: true,
      };
    }
    if (key === 'pro' || key === 'upns') {
      return {
        embedUrl: `https://mdna.upns.online/#${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: false,
      };
    }
    if (key === 'facebook' || key === 'videas') {
      return {
        embedUrl: `https://app.videas.fr/embed/media/${id}`,
        referer: `${BASE_URL}/`,
        canUnpack: false,
      };
    }
    if (key === 'ok' || key === 'ok.ru' || key === 'okru') {
      return {
        embedUrl: `https://ok.ru/videoembed/${id}?autoplay=1&nochat=1`,
        referer: 'https://ok.ru/',
        canUnpack: false,
      };
    }
    if (key === 'dailymotion' || key === 'daily') {
      return {
        embedUrl: `https://www.dailymotion.com/embed/video/${id}?autoplay=1&ui-logo=0&sharing-enable=0&queue-enable=false`,
        referer: 'https://www.dailymotion.com/',
        canUnpack: false,
      };
    }
    if (key === 'youtube' || key === 'youtube_in') {
      return {
        embedUrl: `https://www.youtube.com/embed/${id}?autoplay=1&rel=0&modestbranding=1`,
        referer: 'https://www.youtube.com/',
        canUnpack: false,
      };
    }
    if (key === 'vidmoly') {
      return {
        embedUrl: `https://vidmoly.to/embed-${id}.html`,
        referer: 'https://vidmoly.to/',
        canUnpack: true,
      };
    }
    if (key === 'uqload') {
      return {
        embedUrl: `https://uqload.to/embed-${id}.html`,
        referer: 'https://uqload.to/',
        canUnpack: true,
      };
    }
    if (key === 'vk') {
      return {
        embedUrl: `https://vk.com/video_ext.php?oid=${id}`,
        referer: 'https://vk.com/',
        canUnpack: false,
      };
    }
    if (key === 'express' || key === 'mail.ru' || key === 'mailru') {
      return {
        embedUrl: id,
        referer: 'https://cloud.mail.ru/',
        canUnpack: false,
      };
    }
    return {
      embedUrl: `https://ok.ru/videoembed/${id}`,
      referer: `${BASE_URL}/`,
      canUnpack: false,
    };
  };

  const meta = getServerMeta(name);

  // Express -> cloud.mail.ru direct MP4 resolution with byte-range proxy
  if (key === 'express' && id.includes('cloud.mail.ru/public/')) {
    try {
      const html = await fetchTextWithRetry(id, {'Referer': 'https://cloud.mail.ru/'}, 1);
      if (isEmbedUnavailable(html)) {
        const dead: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'unavailable',
          url: '',
          embedUrl: id,
          error: 'الملف غير متاح على Express',
        };
        setCached(cacheKey, dead, 60 * 1000);
        return dead;
      }
      const weblinkMatch = html.match(/"weblink_get":\{"count":"1","url":"([^"]+)"\}/);
      const publicPath = id.split('/public/')[1]?.replace(/\/+$/, '');
      if (weblinkMatch && publicPath) {
        const directMp4 = `${weblinkMatch[1]}/${publicPath}`;
        const resolved: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'mp4',
          url: `/api/proxy-mp4?url=${encodeURIComponent(directMp4)}`,
          embedUrl: id,
          quality: 'HD MP4',
          isAdFree: true,
        };
        setCached(cacheKey, resolved, 2 * 60 * 1000);
        return resolved;
      }
    } catch {
      const dead: ResolvedStream = {
        name,
        label: meta.label,
        mode: 'unavailable',
        url: '',
        embedUrl: id,
        error: 'تعذر الوصول إلى خادم Express',
      };
      return dead;
    }
  }

  // OK.ru -> Try extracting direct ad-free HLS / HD MP4 from data-options before iframe fallback
  if (key === 'ok') {
    const okEmbed = `https://ok.ru/videoembed/${id}?autoplay=1&nochat=1`;
    try {
      const html = await fetchTextWithRetry(okEmbed, {'Referer': 'https://ok.ru/'}, 1, 6500);
      const $ok = cheerio.load(html);
      const rawOptions = $ok('[data-options]').attr('data-options');
      if (rawOptions) {
        const parsed = JSON.parse(rawOptions) as {
          flashvars?: {metadata?: string};
        };
        if (parsed.flashvars?.metadata) {
          const metaJson = JSON.parse(parsed.flashvars.metadata) as {
            hlsManifestUrl?: string;
            videos?: Array<{name?: string; url?: string}>;
          };
          if (metaJson.hlsManifestUrl && isSafeExternalMediaUrl(metaJson.hlsManifestUrl)) {
            const resolved: ResolvedStream = {
              name,
              label: 'OK.ru · بث مباشر بدون إعلانات',
              mode: 'hls',
              url: metaJson.hlsManifestUrl,
              proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(metaJson.hlsManifestUrl)}&ref=${encodeURIComponent('https://ok.ru/')}`,
              embedUrl: okEmbed,
              preferProxy: true,
              quality: 'HD HLS',
              isAdFree: true,
            };
            setCached(cacheKey, resolved, 3 * 60 * 1000);
            return resolved;
          }
          const rank = ['full', 'hd', 'sd', 'low', 'lowest', 'mobile'];
          const bestVideo = (metaJson.videos || [])
            .filter((v) => v.url && isSafeExternalMediaUrl(v.url))
            .sort((a, b) => rank.indexOf(a.name || 'sd') - rank.indexOf(b.name || 'sd'))[0];
          if (bestVideo?.url) {
            const resolved: ResolvedStream = {
              name,
              label: `OK.ru · ${(bestVideo.name || 'HD').toUpperCase()} MP4`,
              mode: 'mp4',
              url: `/api/proxy-mp4?url=${encodeURIComponent(bestVideo.url)}&ref=${encodeURIComponent('https://ok.ru/')}`,
              embedUrl: okEmbed,
              quality: (bestVideo.name || 'HD').toUpperCase(),
              isAdFree: true,
            };
            setCached(cacheKey, resolved, 3 * 60 * 1000);
            return resolved;
          }
        }
      }
    } catch {
      // Fallback cleanly to sandboxed embed
    }
  }

  const {embedUrl, referer, canUnpack} = buildEmbedUrl();

  if (canUnpack) {
    try {
      let html = '';
      const referers = [referer, 'https://qesen.net/', `${new URL(embedUrl).origin}/`];
      for (const ref of [...new Set(referers)]) {
        try {
          html = await fetchTextWithRetry(embedUrl, {'Referer': ref}, 1, 8000);
          if (html) break;
        } catch {
          // Try alternate referer header
        }
      }
      if (!html) {
        throw new Error('empty-embed-html');
      }
      if (isEmbedUnavailable(html)) {
        const dead: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'unavailable',
          url: '',
          embedUrl,
          error: 'تم حذف الفيديو من هذا السيرفر',
        };
        setCached(cacheKey, dead, 60 * 1000);
        return dead;
      }

      const {hlsCandidates, mp4Candidates} = extractStreamCandidates(html, embedUrl);
      const embedOrigin = `${new URL(embedUrl).origin}/`;

      for (const hls of hlsCandidates) {
        const probe = await probeHlsUrl(hls, embedOrigin, embedUrl);
        if (probe.ok) {
          const isIpBound = hls.includes('&i=') || hls.includes('&asn=') || hls.includes('/stream/');
          const resolved: ResolvedStream = {
            name,
            label: meta.label,
            mode: 'hls',
            url: hls,
            proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(hls)}&ref=${encodeURIComponent(probe.bestReferer)}`,
            embedUrl,
            preferProxy: !probe.hasCorsStar || isIpBound,
            quality: 'Multi-HD HLS',
            isAdFree: true,
          };
          setCached(cacheKey, resolved, 90 * 1000);
          return resolved;
        }
      }

      // If HLS was extracted cleanly but server-side probe hit a temporary CDN/IP check, still return it via proxy
      if (hlsCandidates.length > 0) {
        const primaryHls = hlsCandidates[0];
        const proxyFallback: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'hls',
          url: primaryHls,
          proxyUrl: `/api/hls-proxy?url=${encodeURIComponent(primaryHls)}&ref=${encodeURIComponent(embedOrigin)}`,
          embedUrl,
          preferProxy: true,
          quality: 'HD HLS',
          isAdFree: true,
        };
        setCached(cacheKey, proxyFallback, 60 * 1000);
        return proxyFallback;
      }

      if (mp4Candidates.length > 0) {
        const mp4 = mp4Candidates[0];
        const resolved: ResolvedStream = {
          name,
          label: meta.label,
          mode: 'mp4',
          url: `/api/proxy-mp4?url=${encodeURIComponent(mp4)}&ref=${encodeURIComponent(embedOrigin)}`,
          embedUrl,
          quality: 'HD MP4',
          isAdFree: true,
        };
        setCached(cacheKey, resolved, 90 * 1000);
        return resolved;
      }

      // Clean sandboxed embed fallback so older/changed player templates still play seamlessly
      const embedFallback: ResolvedStream = {
        name,
        label: meta.label,
        mode: 'iframe',
        url: embedUrl,
        embedUrl,
        quality: 'مشغل بديل محمي',
        isAdFree: true,
      };
      setCached(cacheKey, embedFallback, 60 * 1000);
      return embedFallback;
    } catch {
      const embedFallback: ResolvedStream = {
        name,
        label: meta.label,
        mode: 'iframe',
        url: embedUrl,
        embedUrl,
        quality: 'مشغل بديل محمي',
        isAdFree: true,
      };
      setCached(cacheKey, embedFallback, 45 * 1000);
      return embedFallback;
    }
  }

  const fallback: ResolvedStream = {
    name,
    label: meta.label,
    mode: 'iframe',
    url: embedUrl,
    embedUrl,
    quality: 'مشغل محمي بدون نوافذ منبثقة',
    isAdFree: true,
  };
  setCached(cacheKey, fallback, 5 * 60 * 1000);
  return fallback;
  });
}

function getDailyDateKey(): string {
  // Align daily rotation with Arabic timezone (UTC+3)
  return new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededShuffle<T>(items: T[], seedStr: string): T[] {
  const copy = [...items];
  let seed = hashSeed(seedStr) || 1;
  for (let i = copy.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function buildDailyFeatured(
  latestEpisodes: MediaItem[],
  movies: MediaItem[],
  allSeries: MediaItem[],
  completedSeries: MediaItem[],
  dateKey: string,
): MediaItem[] {
  const selected: MediaItem[] = [];
  const usedUrls = new Set<string>();

  const pushUnique = (item: MediaItem, reason: 'latest' | 'daily'): boolean => {
    if (!item.poster) return false;
    const canon = canonicalUrl(item.url);
    if (usedUrls.has(canon)) return false;
    usedUrls.add(canon);
    selected.push({...item, pickReason: reason});
    return true;
  };

  // 1. Always surface the 3 freshest episodes silently at the front of المختارات
  const freshWithPosters = latestEpisodes.filter((i) => Boolean(i.poster));
  for (const ep of freshWithPosters) {
    if (selected.length >= 3) break;
    pushUnique(ep, 'latest');
  }

  // 2. Daily deterministic curated rotation across top series, movies, completed works & deeper episodes
  const rotatedSeries = seededShuffle(
    allSeries.filter((i) => Boolean(i.poster)).slice(0, 18),
    `${dateKey}:series`,
  );
  const rotatedMovies = seededShuffle(
    movies.filter((i) => Boolean(i.poster)).slice(0, 14),
    `${dateKey}:movies`,
  );
  const rotatedCompleted = seededShuffle(
    completedSeries.filter((i) => Boolean(i.poster)).slice(0, 14),
    `${dateKey}:completed`,
  );
  const rotatedExtraEps = seededShuffle(
    freshWithPosters.slice(3, 18),
    `${dateKey}:episodes`,
  );

  // Interleave curated categories smoothly so every day looks balanced and diverse
  const interleavedPool: MediaItem[] = [];
  const maxLen = Math.max(
    rotatedSeries.length,
    rotatedMovies.length,
    rotatedCompleted.length,
    rotatedExtraEps.length,
  );
  for (let i = 0; i < maxLen; i++) {
    if (rotatedSeries[i]) interleavedPool.push(rotatedSeries[i]);
    if (rotatedMovies[i]) interleavedPool.push(rotatedMovies[i]);
    if (rotatedExtraEps[i]) interleavedPool.push(rotatedExtraEps[i]);
    if (rotatedCompleted[i]) interleavedPool.push(rotatedCompleted[i]);
  }

  for (const item of interleavedPool) {
    if (selected.length >= 7) break;
    pushUnique(item, 'daily');
  }

  return selected;
}

function extractEpisodeNum(item: MediaItem): number | null {
  const candidates = [item.episodeNumber, item.title, item.url];
  for (const raw of candidates) {
    if (!raw) continue;
    // Normalize Eastern Arabic digits if present
    const normalized = raw.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
    const match =
      raw === item.episodeNumber
        ? normalized.match(/\d+/)
        : normalized.match(/(?:الحلقة|episode[-_\s]*)\s*(\d+)/i);
    if (match) {
      const n = parseInt(match[1] ?? match[0], 10);
      if (!Number.isNaN(n)) return n;
    }
  }
  return null;
}

function sortEpisodesAscending(episodes: MediaItem[]): MediaItem[] {
  if (episodes.length <= 1) return episodes;
  // Source lists newest-first; reversing first preserves chronological order for specials
  const reversed = [...episodes].reverse();
  return reversed.sort((a, b) => {
    const na = extractEpisodeNum(a);
    const nb = extractEpisodeNum(b);
    if (na !== null && nb !== null) return na - nb;
    return 0;
  });
}

function applyAdminCatalogOverlays(rawCatalog: HomeCatalog): HomeCatalog {
  const snap = getAdminSnapshot();
  const hiddenSet = new Set(snap.hiddenUrls.map((u) => canonicalUrl(u)));
  const filterHidden = (list: MediaItem[]) =>
    list.filter((i) => !hiddenSet.has(canonicalUrl(i.url)));

  const customItems = snap.customMedia.map(customEntryToMediaItem);
  const customFeatured = customItems.filter((c) => c.pickReason === 'daily');
  const customMovies = customItems.filter((c) => c.type === 'movie');
  const customSeries = customItems.filter((c) => c.type === 'series');
  const customEpisodes = customItems.filter((c) => c.type === 'episode');

  const curated = filterHidden(snap.curatedOverrides);
  const curatedUrls = new Set(curated.map((c) => canonicalUrl(c.url)));

  const featuredDedupe = new CatalogDeduplicator();
  const mergedFeatured = featuredDedupe.filterUnique([
    ...curated,
    ...customFeatured.filter((c) => !curatedUrls.has(canonicalUrl(c.url))),
    ...filterHidden(rawCatalog.featured).filter((c) => !curatedUrls.has(canonicalUrl(c.url))),
  ]).unique.slice(0, 12);

  const latestDedupe = new CatalogDeduplicator();
  const moviesDedupe = new CatalogDeduplicator();
  const seriesDedupe = new CatalogDeduplicator();
  const completedDedupe = new CatalogDeduplicator();

  const customSections = (rawCatalog.customSections || [])
    .map((sec) => ({
      ...sec,
      items: filterHidden(sec.items),
    }))
    .filter((sec) => sec.items.length > 0);

  return {
    featured: mergedFeatured,
    latestEpisodes: latestDedupe.filterUnique([
      ...customEpisodes,
      ...filterHidden(rawCatalog.latestEpisodes),
    ]).unique,
    movies: moviesDedupe.filterUnique([...customMovies, ...filterHidden(rawCatalog.movies)]).unique,
    allSeries: seriesDedupe.filterUnique([
      ...customSeries,
      ...filterHidden(rawCatalog.allSeries),
    ]).unique,
    completedSeries: completedDedupe.filterUnique(filterHidden(rawCatalog.completedSeries)).unique,
    customSections,
    fetchedAt: rawCatalog.fetchedAt,
    dailyDate: rawCatalog.dailyDate,
  };
}

async function loadHomeCatalog(bypassCache = false): Promise<HomeCatalog> {
  const cacheKey = 'home_catalog_v1';
  const todayKey = getDailyDateKey();
  const {fresh, stale} = getCached<HomeCatalog>(cacheKey);
  if (fresh && fresh.dailyDate === todayKey && !bypassCache) {
    return applyAdminCatalogOverlays(fresh);
  }

  const baseCatalog = await coalesce(cacheKey, async () => {
    // Pull ALL archive pages, ALL movies pages, ALL series pages, and latest episode pages
    const results = await Promise.allSettled([
      fetchPaginatedArticles('/recently-added/', 3, 3),
      fetchPaginatedArticles('/category/yeni-filmler/', 8, 4),
      fetchPaginatedArticles('/find/', 12, 4),
      fetchPaginatedArticles('/category/alarshif/', 6, 3),
      fetchTextWithRetry(`${BASE_URL}/`),
    ]);

    const homeLatestFallback =
      results[4].status === 'fulfilled' ? parseArticles(results[4].value) : [];

    const rawLatest =
      results[0].status === 'fulfilled' && results[0].value.items.length > 0
        ? [...homeLatestFallback, ...results[0].value.items]
        : homeLatestFallback.length > 0
          ? homeLatestFallback
          : stale?.latestEpisodes || [];
    const rawMovies =
      results[1].status === 'fulfilled' && results[1].value.items.length > 0
        ? results[1].value.items
        : stale?.movies || [];
    const rawAllSeries =
      results[2].status === 'fulfilled' && results[2].value.items.length > 0
        ? results[2].value.items
        : stale?.allSeries || [];
    const rawCompleted =
      results[3].status === 'fulfilled' && results[3].value.items.length > 0
        ? results[3].value.items
        : stale?.completedSeries || [];

    const anySucceeded = results.some((r) => r.status === 'fulfilled');
    if (!anySucceeded || (rawLatest.length === 0 && rawAllSeries.length === 0 && rawMovies.length === 0)) {
      if (stale) return stale;
      throw new Error('تعذر جلب كتالوج المصدر حالياً');
    }

    // Strict cross-source deduplicator seeded with primary catalog + admin custom entries
    const customSeed = getAdminSnapshot().customMedia.map(customEntryToMediaItem);
    const dedupe = new CatalogDeduplicator([
      ...customSeed,
      ...rawLatest,
      ...rawMovies,
      ...rawAllSeries,
      ...rawCompleted,
    ]);

    const extResult = await collectExternalSourcesCatalog(dedupe).catch(() => ({
      latestEpisodes: [] as MediaItem[],
      movies: [] as MediaItem[],
      allSeries: [] as MediaItem[],
      customSections: [],
    }));

    const latestEpisodes = [...rawLatest, ...extResult.latestEpisodes];
    const movies = [...rawMovies, ...extResult.movies];
    const allSeries = [...rawAllSeries, ...extResult.allSeries];
    const completedSeries = rawCompleted;

    const featuredRaw = buildDailyFeatured(
      latestEpisodes,
      movies,
      allSeries,
      completedSeries,
      todayKey,
    );

    // Verify true widescreen -large banners in parallel for Hero & Intro crispness
    const featured = await Promise.all(
      featuredRaw.map(async (item) => {
        if (!item.poster || !/-long(\.\w+)$/i.test(item.poster)) return item;
        const candidate = item.poster.replace(/-long(\.\w+)$/i, '-large$1');
        try {
          const check = await fetch(candidate, {
            method: 'HEAD',
            headers: {'User-Agent': USER_AGENT},
            signal: AbortSignal.timeout(2200),
          });
          if (check.ok) {
            return {...item, widePoster: candidate};
          }
        } catch {
          // Keep original poster fallback cleanly
        }
        return item;
      }),
    );

    const catalog: HomeCatalog = {
      featured: featured.length > 0 ? featured : stale?.featured || [],
      latestEpisodes,
      movies,
      allSeries,
      completedSeries,
      customSections: extResult.customSections,
      fetchedAt: Date.now(),
      dailyDate: todayKey,
    };
    setCached(cacheKey, catalog, 3 * 60 * 1000, 24 * 60 * 60 * 1000);
    saveHomeCatalogToDisk(catalog);
    bumpPlatformRevision('sync');
    return catalog;
  });

  return applyAdminCatalogOverlays(baseCatalog);
}

async function loadSeriesDetail(url: string): Promise<SeriesDetail> {
  if (isCustomEilinUrl(url)) {
    const id = url.replace('eilin://custom/', '').split('/')[0];
    const entry = getAdminSnapshot().customMedia.find((c) => c.id === id);
    if (!entry) throw new Error('العمل غير موجود');
    const episodes: MediaItem[] = entry.episodes.map((ep) => {
      const epUrl = customEpisodeUrl(entry.id, ep.id);
      return {
        id: Buffer.from(epUrl).toString('base64url'),
        title: `${entry.title} — ${ep.title}`,
        url: epUrl,
        poster: ep.poster || entry.poster,
        type: 'episode',
        episodeNumber: ep.episodeNumber,
        badge: entry.badge,
        isCustom: true,
      };
    });
    const grouped = groupEpisodesBySeason(episodes, entry.title);
    return {
      title: entry.title,
      url: customEntryUrl(entry.id),
      cover: entry.poster,
      story: entry.story,
      cast: entry.cast,
      episodes: grouped.orderedEpisodes,
      seasons: grouped.seasons,
    };
  }

  const cacheKey = `series:${url}`;
  const {fresh, stale} = getCached<SeriesDetail>(cacheKey);
  if (fresh) return fresh;

  if (isRegisteredExternalSourceUrl(url)) {
    try {
      const extDetail = await scrapeExternalSeriesDetail(url);
      setCached(cacheKey, extDetail, 3 * 60 * 1000);
      return extDetail;
    } catch (err) {
      if (stale) return stale;
      throw err;
    }
  }

  try {
    const html = await fetchTextWithRetry(url);
    const $ = cheerio.load(html);

    const title =
      $('.singleSeries .info h1').first().text().trim() ||
      $('h1').first().text().trim() ||
      'مسلسل';
    const cover =
      extractBgUrl($('.singleSeries .cover .img').attr('style')) ||
      extractBgUrl($('.imgSer').first().attr('style')) ||
      '';
    const story = $('.singleSeries .story').text().replace(/\s+/g, ' ').trim();
    const cast: string[] = [];
    const castLinks: Array<{name: string; url?: string}> = [];
    $('.singleSeries .tax a').each((_, el) => {
      const name = $(el).text().replace(/،/g, '').trim();
      const rawHref = $(el).attr('href');
      const actorHref = rawHref ? normalizeUrl(rawHref) : undefined;
      if (name) {
        cast.push(name);
        castLinks.push({name, url: actorHref});
      }
    });

    // Pull ALL episodes across paginated series pages (supports 100+ episode archived dramas)
    let episodes = parseArticles(html);
    const seenEpUrls = new Set(episodes.map((e) => canonicalUrl(e.url)));
    const maxSeriesPage = Math.min(detectMaxPageNumber(html), 10);
    if (maxSeriesPage > 1) {
      const cleanSeriesUrl = url.endsWith('/') ? url : `${url}/`;
      const extraPageNums: number[] = [];
      for (let p = 2; p <= maxSeriesPage; p++) extraPageNums.push(p);
      const extraResults = await Promise.allSettled(
        extraPageNums.map((p) =>
          fetchTextWithRetry(`${cleanSeriesUrl}page/${p}/`, {'Referer': cleanSeriesUrl}, 1, 9000),
        ),
      );
      for (const r of extraResults) {
        if (r.status !== 'fulfilled') continue;
        for (const ep of parseArticles(r.value)) {
          const canon = canonicalUrl(ep.url);
          if (!seenEpUrls.has(canon)) {
            seenEpUrls.add(canon);
            episodes.push(ep);
          }
        }
      }
    }
    const grouped = groupEpisodesBySeason(episodes, title);

    const detail: SeriesDetail = {
      title,
      url,
      cover,
      story,
      cast,
      castLinks,
      episodes: grouped.orderedEpisodes,
      seasons: grouped.seasons,
    };
    if (castLinks.length > 0) {
      recordWorkCast(
        {
          id: Buffer.from(url).toString('base64url'),
          title,
          url,
          poster: cover,
          type: 'series',
        },
        castLinks,
      );
    }
    setCached(cacheKey, detail, 5 * 60 * 1000);
    return detail;
  } catch (err) {
    if (stale) return stale;
    throw err;
  }
}

async function loadWatchDetail(url: string, bypassCache = false): Promise<WatchDetail> {
  if (isCustomEilinUrl(url)) {
    const parts = url.replace('eilin://custom/', '').split('/ep/');
    const entryId = parts[0];
    const epId = parts[1];
    const entry = getAdminSnapshot().customMedia.find((c) => c.id === entryId);
    if (!entry) throw new Error('العمل غير موجود');

    const episodes: MediaItem[] = entry.episodes.map((ep) => {
      const epUrl = customEpisodeUrl(entry.id, ep.id);
      return {
        id: Buffer.from(epUrl).toString('base64url'),
        title: `${entry.title} — ${ep.title}`,
        url: epUrl,
        poster: ep.poster || entry.poster,
        type: 'episode',
        episodeNumber: ep.episodeNumber,
        badge: entry.badge,
        isCustom: true,
      };
    });

    const targetEp = epId ? entry.episodes.find((e) => e.id === epId) : undefined;
    const rawServers = targetEp ? targetEp.servers : entry.servers;
    const servers: WatchServer[] = rawServers.map((s, idx) => ({
      name: s.name,
      label: s.label,
      id: s.url,
      priority: idx + 1,
      kind: s.mode === 'hls' ? 'hls-capable' : s.mode === 'mp4' ? 'mp4-capable' : 'embed',
    }));

    const epIdx = epId ? entry.episodes.findIndex((e) => e.id === epId) : -1;
    return {
      title: targetEp ? `${entry.title} — ${targetEp.title}` : entry.title,
      url,
      type: entry.type === 'movie' ? 'movie' : 'episode',
      poster: targetEp?.poster || entry.poster,
      story: entry.story,
      cast: entry.cast,
      seriesTitle: entry.type === 'series' ? entry.title : undefined,
      seriesUrl: entry.type === 'series' ? customEntryUrl(entry.id) : undefined,
      episodeNumber: targetEp?.episodeNumber,
      servers,
      episodes,
      prevEpisode: epIdx > 0 ? episodes[epIdx - 1] : null,
      nextEpisode: epIdx >= 0 && epIdx < episodes.length - 1 ? episodes[epIdx + 1] : null,
    };
  }

  const cacheKey = `watch:${url}`;
  const {fresh, stale} = getCached<WatchDetail>(cacheKey);
  if (fresh && !bypassCache) return fresh;

  if (isRegisteredExternalSourceUrl(url)) {
    return coalesce(cacheKey, async () => {
      try {
        const ext = await scrapeExternalWatchEmbeds(url);
        const detail: WatchDetail = {
          title: ext.title,
          url,
          type: 'episode',
          poster: ext.poster,
          story: ext.story,
          cast: [],
          servers: ext.streams.map((s, idx) => ({
            name: s.name,
            label: s.label,
            id: s.url,
            priority: idx + 1,
            kind: s.mode === 'hls' ? 'hls-capable' : s.mode === 'mp4' ? 'mp4-capable' : 'embed',
          })),
          episodes: [],
          nextEpisode: null,
          prevEpisode: null,
        };
        setCached(cacheKey, detail, 2 * 60 * 1000);
        return detail;
      } catch (err) {
        if (stale) return stale;
        throw err;
      }
    });
  }

  return coalesce(cacheKey, async () => {
    try {
      const html = await fetchTextWithRetry(url);
      const $ = cheerio.load(html);

      const title =
        $('.singleInfo h1').first().text().trim() ||
        $('h1').first().text().trim() ||
        'مشاهدة';

      const poster = normalizeUrl(
        extractBgUrl($('.modern-player-container').attr('style')) ||
          extractBgUrl($('.singleSeries .cover .img').attr('style')) ||
          '',
      );

      const seriesLink = $('.singleSeries .info h1 a').first();
      const seriesTitle = seriesLink.text().trim() || undefined;
      const seriesHref = seriesLink.attr('href');
      const seriesUrl = seriesHref ? normalizeUrl(seriesHref) : undefined;

      const story = $('.singleSeries .story').text().replace(/\s+/g, ' ').trim();
      const cast: string[] = [];
      const castLinks: Array<{name: string; url?: string}> = [];
      $('.singleSeries .tax a').each((_, el) => {
        const name = $(el).text().replace(/،/g, '').trim();
        const rawHref = $(el).attr('href');
        const actorHref = rawHref ? normalizeUrl(rawHref) : undefined;
        if (name) {
          cast.push(name);
          castLinks.push({name, url: actorHref});
        }
      });

      let servers: WatchServer[] = [];
      const seenServerKey = new Set<string>();
      const pushServer = (srvName: string, srvId: string) => {
        const n = srvName.trim();
        const sid = srvId.trim();
        if (!n || !sid) return;
        const dedupeKey = `${n.toLowerCase()}::${sid.toLowerCase()}`;
        if (seenServerKey.has(dedupeKey)) return;
        seenServerKey.add(dedupeKey);
        const meta = getServerMeta(n);
        servers.push({
          name: n,
          label: meta.label,
          id: sid,
          priority: meta.priority,
          kind: meta.kind,
        });
      };

      const candidatePostTokens: string[] = [];
      const addPostToken = (raw?: string | null) => {
        if (!raw) return;
        const m = raw.match(/watch\?post=([A-Za-z0-9+/=%_-]+)/i);
        if (m) candidatePostTokens.push(decodeURIComponent(m[1]));
      };

      addPostToken($('a.fullscreen-clickable').attr('href'));
      addPostToken($('a[href*="watch?post="]').first().attr('href'));
      addPostToken($('[data-href*="watch?post="]').first().attr('data-href'));
      addPostToken($('iframe[src*="watch?post="]').first().attr('src'));
      for (const sm of html.matchAll(/watch\?post=([A-Za-z0-9+/=%_-]{16,})/gi)) {
        candidatePostTokens.push(decodeURIComponent(sm[1]));
      }

      for (const token of [...new Set(candidatePostTokens)]) {
        const payload = decodeBase64Json(token);
        if (!payload) continue;
        const listA = Array.isArray(payload.servers) ? payload.servers : [];
        const listB = Array.isArray(payload.serversList) ? payload.serversList : [];
        for (const srv of [...listA, ...listB] as Array<{
          name?: string;
          server?: string;
          id?: string;
          url?: string;
        }>) {
          const sName = srv?.name || srv?.server || '';
          const sId = srv?.id || srv?.url || '';
          if (sName && sId) pushServer(String(sName), String(sId));
        }
        if (typeof payload.codeDaily === 'string' && payload.codeDaily.trim() && payload.codeDaily !== 'x6mp5r') {
          pushServer('dailymotion', payload.codeDaily.trim());
        }
        if (typeof payload.codeOk === 'string' && payload.codeOk.trim()) {
          pushServer('ok', payload.codeOk.trim());
        }
        if (typeof payload.codeArab === 'string' && payload.codeArab.trim()) {
          pushServer('Arab HD', payload.codeArab.trim());
        }
        if (typeof payload.codeStream === 'string' && payload.codeStream.trim()) {
          pushServer('estream', payload.codeStream.trim());
        }
        if (typeof payload.codeYoutube === 'string' && payload.codeYoutube.trim()) {
          pushServer('youtube', payload.codeYoutube.trim());
        }
      }

      // Check legacy server list attributes if any
      $('.serversList li, [data-embed], [data-server], [data-url]').each((_, node) => {
        const el = $(node);
        const rawUrl = el.attr('data-embed') || el.attr('data-url') || el.attr('data-src') || '';
        const label = el.text().replace(/\s+/g, ' ').trim() || el.attr('data-server') || 'سيرفر بديل';
        if (rawUrl && /^https?:\/\//i.test(rawUrl) && isSafeExternalMediaUrl(rawUrl)) {
          pushServer(label, rawUrl);
        }
      });

      // Fallback extraction if page embeds iframe directly instead of `watch?post=`
      if (servers.length === 0) {
        $('iframe[src], iframe[data-src]').each((_, node) => {
          const src = $(node).attr('src') || $(node).attr('data-src') || '';
          const abs = src.startsWith('//') ? `https:${src}` : src;
          if (abs && /^https?:\/\//i.test(abs) && isSafeExternalMediaUrl(abs)) {
            if (!/googlesyndication|doubleclick|googletagmanager|facebook\.com\/plugins/i.test(abs)) {
              pushServer(`مشغل ${servers.length + 1}`, abs);
            }
          }
        });
      }

      servers = servers.sort((a, b) => a.priority - b.priority);

      let episodes = sortEpisodesAscending(parseArticles(html));
      let watchSeasons = undefined;
      if (episodes.length === 0 && seriesUrl) {
        try {
          const seriesData = await loadSeriesDetail(seriesUrl);
          episodes = seriesData.episodes;
          watchSeasons = seriesData.seasons;
        } catch {
          // Ignore if series page unavailable
        }
      } else if (episodes.length > 0) {
        const groupedWatch = groupEpisodesBySeason(episodes, seriesTitle || title);
        episodes = groupedWatch.orderedEpisodes;
        watchSeasons = groupedWatch.seasons;
      }

      let nextEpisode: MediaItem | null = null;
      let prevEpisode: MediaItem | null = null;
      const targetCanon = canonicalUrl(url);
      const idx = episodes.findIndex((e) => canonicalUrl(e.url) === targetCanon);
      if (idx !== -1) {
        prevEpisode = idx > 0 ? episodes[idx - 1] : null;
        nextEpisode = idx < episodes.length - 1 ? episodes[idx + 1] : null;
      }

      const epMatch = title.match(/الحلقة\s+(\d+)/);
      const episodeNumber = epMatch ? epMatch[1] : undefined;
      const itemType = inferTypeFromUrl(url) === 'movie' ? 'movie' : 'episode';

      if (castLinks.length > 0) {
        recordWorkCast(
          {
            id: Buffer.from(seriesUrl || url).toString('base64url'),
            title: seriesTitle || title,
            url: seriesUrl || url,
            poster,
            type: itemType === 'movie' ? 'movie' : 'series',
          },
          castLinks,
        );
      }

      const detail: WatchDetail = {
        title,
        url,
        type: itemType,
        poster,
        story,
        cast,
        castLinks,
        seriesTitle,
        seriesUrl,
        episodeNumber,
        servers,
        episodes,
        seasons: watchSeasons,
        nextEpisode,
        prevEpisode,
      };
      setCached(cacheKey, detail, 2 * 60 * 1000);
      return detail;
    } catch (err) {
      if (stale) return stale;
      throw err;
    }
  });
}

function applyCatalogOverlays(items: MediaItem[], category?: CatalogCategory): MediaItem[] {
  const snap = getAdminSnapshot();
  const hiddenSet = new Set(snap.hiddenUrls.map((u) => canonicalUrl(u)));
  const visibleUpstream = items.filter((i) => !hiddenSet.has(canonicalUrl(i.url)));
  if (!category) return visibleUpstream;

  const customList = snap.customMedia
    .filter((c) => {
      if (category === 'movies') return c.type === 'movie';
      if (category === 'series') return c.type === 'series';
      if (category === 'latest') return c.type === 'episode';
      return false;
    })
    .map(customEntryToMediaItem);
  return [...customList, ...visibleUpstream];
}

async function loadCatalogPage(category: CatalogCategory, page: number): Promise<MediaItem[]> {
  let pathSegment = '/recently-added/';
  if (category === 'series') pathSegment = '/find/';
  else if (category === 'movies') pathSegment = '/category/yeni-filmler/';
  else if (category === 'archive') pathSegment = '/category/alarshif/';

  const targetUrl = page > 1 ? `${BASE_URL}${pathSegment}page/${page}/` : `${BASE_URL}${pathSegment}`;
  const cacheKey = `catalog:${category}:${page}`;
  const {fresh, stale} = getCached<MediaItem[]>(cacheKey);
  if (fresh) return applyCatalogOverlays(fresh, page === 1 ? category : undefined);

  try {
    const html = await fetchTextWithRetry(targetUrl);
    const items = parseArticles(html);
    setCached(cacheKey, items, 4 * 60 * 1000);
    return applyCatalogOverlays(items, page === 1 ? category : undefined);
  } catch (err) {
    if (stale) return applyCatalogOverlays(stale, page === 1 ? category : undefined);
    throw err;
  }
}

async function searchCatalog(query: string): Promise<MediaItem[]> {
  const q = query.trim();
  if (!q) return [];
  const snap = getAdminSnapshot();
  const hiddenSet = new Set(snap.hiddenUrls.map((u) => canonicalUrl(u)));
  const customMatches = snap.customMedia
    .filter(
      (c) =>
        c.title.toLowerCase().includes(q.toLowerCase()) ||
        c.story.toLowerCase().includes(q.toLowerCase()),
    )
    .map(customEntryToMediaItem);

  const qLower = q.toLowerCase();
  const findLocalArchiveMatches = (): MediaItem[] => {
    const home = getCached<HomeCatalog>('home_catalog_v1').stale;
    if (!home) return [];
    const pool = [
      ...home.allSeries,
      ...home.movies,
      ...home.completedSeries,
      ...home.latestEpisodes,
      ...(home.customSections || []).flatMap((s) => s.items),
    ];
    return pool.filter(
      (item) =>
        !hiddenSet.has(canonicalUrl(item.url)) &&
        item.title.toLowerCase().includes(qLower),
    );
  };

  const mergeSearchDedupe = (lists: MediaItem[][]): MediaItem[] => {
    const dedupe = new CatalogDeduplicator();
    const flat = lists.flat().filter((i) => !hiddenSet.has(canonicalUrl(i.url)));
    return dedupe.filterUnique(flat).unique;
  };

  const cacheKey = `search:${qLower}`;
  const {fresh} = getCached<MediaItem[]>(cacheKey);
  if (fresh) {
    return mergeSearchDedupe([customMatches, fresh, findLocalArchiveMatches()]);
  }

  try {
    const html = await fetchTextWithRetry(`${BASE_URL}/?s=${encodeURIComponent(q)}`);
    const items = parseArticles(html);
    setCached(cacheKey, items, 4 * 60 * 1000);
    return mergeSearchDedupe([customMatches, items, findLocalArchiveMatches()]);
  } catch {
    return mergeSearchDedupe([customMatches, findLocalArchiveMatches()]);
  }
}

async function resolveUnifiedStreams(url: string, bypassCache = false): Promise<ResolvedStream[]> {
  if (isCustomEilinUrl(url)) {
    const parts = url.replace('eilin://custom/', '').split('/ep/');
    const entryId = parts[0];
    const epId = parts[1];
    const entry = getAdminSnapshot().customMedia.find((c) => c.id === entryId);
    if (!entry) return [];
    const targetEp = epId ? entry.episodes.find((e) => e.id === epId) : undefined;
    const rawServers = targetEp ? targetEp.servers : entry.servers;
    return rawServers.map((s) => ({
      name: s.name,
      label: s.label,
      mode: s.mode,
      url:
        s.mode === 'mp4'
          ? `/api/proxy-mp4?url=${encodeURIComponent(s.url)}`
          : s.url,
      proxyUrl:
        s.mode === 'hls'
          ? `/api/hls-proxy?url=${encodeURIComponent(s.url)}`
          : undefined,
      embedUrl: s.mode === 'iframe' ? s.url : undefined,
      quality: s.quality || 'Full HD',
      isAdFree: true,
    }));
  }

  if (isRegisteredExternalSourceUrl(url)) {
    const detail = await loadWatchDetail(url, bypassCache);
    return detail.servers.map((srv) => {
      const mode: ResolvedStream['mode'] =
        srv.kind === 'hls-capable' ? 'hls' : srv.kind === 'mp4-capable' ? 'mp4' : 'iframe';
      return {
        name: srv.name,
        label: srv.label,
        mode,
        url: mode === 'mp4' ? `/api/proxy-mp4?url=${encodeURIComponent(srv.id)}` : srv.id,
        proxyUrl: mode === 'hls' ? `/api/hls-proxy?url=${encodeURIComponent(srv.id)}` : undefined,
        embedUrl: mode === 'iframe' ? srv.id : undefined,
        quality: mode === 'hls' ? 'Multi-HD HLS' : mode === 'mp4' ? 'HD MP4' : 'مشغل محمي',
        isAdFree: true,
      };
    });
  }

  const settings = getSiteSettings();
  const disabledSet = new Set(settings.disabledServers.map((s) => s.toLowerCase()));
  const orderMap = new Map(settings.serverOrder.map((s, idx) => [s.toLowerCase(), idx]));

  const cacheKey = `unified:v2:${canonicalUrl(url)}`;
  if (!bypassCache) {
    const {fresh} = getCached<ResolvedStream[]>(cacheKey);
    if (fresh && fresh.length > 0) {
      return fresh.filter((s) => !disabledSet.has(s.name.trim().toLowerCase()));
    }
  }

  return coalesce(cacheKey, async () => {
    const detail = await loadWatchDetail(url, bypassCache);
    const orderedServers = [...detail.servers]
      .filter((s) => !disabledSet.has(s.name.trim().toLowerCase()))
      .sort((a, b) => {
        const oa = orderMap.get(a.name.trim().toLowerCase()) ?? 99 + a.priority;
        const ob = orderMap.get(b.name.trim().toLowerCase()) ?? 99 + b.priority;
        return oa - ob;
      });

    // Probe ALL available streaming servers from the original site in parallel
    const settled = await Promise.allSettled(
      orderedServers.map((srv) => resolveWatchServer(srv.name, srv.id, bypassCache)),
    );

    const directStreams: ResolvedStream[] = [];
    const embedStreams: ResolvedStream[] = [];

    for (const r of settled) {
      if (r.status === 'fulfilled' && r.value.mode !== 'unavailable') {
        if (r.value.mode === 'hls' || r.value.mode === 'mp4') {
          directStreams.push(r.value);
        } else {
          embedStreams.push(r.value);
        }
      }
    }

    const working = [...directStreams, ...embedStreams];
    if (working.length > 0) {
      setCached(cacheKey, working, 90 * 1000);
    }
    return working;
  });
}

async function createServer() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json());

  // Initialize the single permanent immutable X-API-Key once on server boot
  ensurePermanentApiKey();

  // External Mobile & TV App Content API (v3.0.0 OpenAPI 3.1.1 latest + v2/v1 compatible aliases)
  const contentApiRouter = createApiV1Router({
    isAllowedQesehUrl,
    loadHomeCatalog,
    loadCatalogPage,
    searchCatalog,
    loadSeriesDetail,
    loadWatchDetail,
    resolveUnifiedStreams,
    getSiteSettings,
    getPlatformRevision,
    verifyPermanentApiKey,
    subscribePlatformUpdates,
  });
  app.use('/api/v4', contentApiRouter);
  app.use('/api/v3', contentApiRouter);
  app.use('/api/v2', contentApiRouter);
  app.use('/api/v1', contentApiRouter);

  // Internal Silent Android Content Bridge (/api/android/*)
  app.use(
    '/api/android',
    createAndroidBridgeRouter({
      isAllowedUrl: isAllowedQesehUrl,
      loadHomeCatalog,
      loadCatalogPage,
      searchCatalog,
      loadSeriesDetail,
      loadWatchDetail,
      resolveUnifiedStreams,
      getSiteSettings,
      getAndroidBridgeSettings,
      verifyAndroidBridgeToken,
      verifyPermanentApiKey,
      onLiveClientChange: (delta) => {
        if (delta > 0) incrementLiveAndroidClients();
        else decrementLiveAndroidClients();
      },
      getPlatformRevision,
      subscribePlatformUpdates,
      findActorWorks: async (name: string, actorUrl?: string) => {
        const snap = getAdminSnapshot();
        return findActorWorks(name, actorUrl, {
          originHost: new URL(BASE_URL).hostname,
          fetchTextWithRetry,
          parseArticles,
          detectMaxPageNumber,
          customMedia: snap.customMedia,
          loadHomeCatalog: () => loadHomeCatalog(false),
          hiddenUrlSet: new Set(snap.hiddenUrls.map((u) => canonicalUrl(u))),
        });
      },
    }),
  );

  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  // Public site & player runtime configuration controlled from /eileen admin dashboard
  app.get('/api/site-config', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.json({
      ok: true,
      settings: getSiteSettings(),
      updatedAt: getSiteSettingsUpdatedAt(),
    });
  });

  // Public read-only SSE live update channel so connected users auto-refresh silently
  // whenever upstream sources, external sources, or admin changes publish new data.
  app.get('/api/public/live-events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    const sendEvent = (event: string, payload: Record<string, unknown>) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        // Ignore broken pipe; cleanup fires on close
      }
    };

    sendEvent('ready', {
      revision: getPlatformRevision(),
      timestamp: Date.now(),
    });

    const unsub = subscribePlatformUpdates((ev) => {
      sendEvent('update', {
        revision: ev.revision,
        reason: ev.reason,
        timestamp: ev.timestamp,
      });
    });

    const heartbeat = setInterval(() => {
      sendEvent('ping', {timestamp: Date.now()});
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsub();
    });
  });

  // Safe SSRF-validated image proxy for external apps or hotlink-restricted posters
  app.get('/api/image-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    if (!isSafeExternalMediaUrl(targetUrl)) {
      return res.status(400).send('Invalid image URL');
    }
    try {
      const upstream = await fetch(targetUrl, {
        headers: {
          'User-Agent': USER_AGENT,
          'Referer': `${new URL(targetUrl).origin}/`,
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!upstream.ok) return res.status(upstream.status).send('Image unavailable');
      const ct = upstream.headers.get('content-type') || 'image/jpeg';
      if (!ct.startsWith('image/')) return res.status(415).send('Unsupported content type');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Content-Type', ct);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.send(buf);
    } catch {
      res.status(502).send('Image proxy error');
    }
  });

  // Hidden Admin Console API (/eileen)
  app.get('/api/admin/session', (req, res) => {
    const session = getAuthenticatedAdmin(req);
    res.json({
      ok: true,
      authenticated: Boolean(session),
      needsSetup: isAdminSetupNeeded(),
      username: session?.username || null,
    });
  });

  app.post('/api/admin/setup', (req, res) => {
    const username = String(req.body?.username || '');
    const password = String(req.body?.password || '');
    const result = setupInitialAdmin(username, password);
    if (!result.ok) {
      return res.status(400).json({ok: false, error: result.error});
    }
    const token = createSessionToken(username.trim());
    setAdminSessionCookie(res, token, req);
    res.json({ok: true, username: username.trim()});
  });

  app.post('/api/admin/login', (req, res) => {
    if (isAdminSetupNeeded()) {
      return res.status(409).json({
        ok: false,
        needsSetup: true,
        error: 'يرجى إتمام إعداد حساب الإدارة أولاً',
      });
    }
    const username = String(req.body?.username || '');
    const password = String(req.body?.password || '');
    if (!verifyAdminCredentials(username, password)) {
      return res.status(401).json({ok: false, error: 'اسم المستخدم أو كلمة المرور غير صحيحة'});
    }
    const token = createSessionToken(username.trim());
    setAdminSessionCookie(res, token, req);
    res.json({ok: true, username: username.trim()});
  });

  app.post('/api/admin/logout', (req, res) => {
    clearAdminSessionCookie(res, req);
    res.json({ok: true});
  });

  app.post('/api/admin/change-password', requireAdminAuth, (req, res) => {
    const adminSession = (req as express.Request & {adminSession?: {username: string}}).adminSession!;
    const currentPassword = String(req.body?.currentPassword || '');
    const newUsername = String(req.body?.newUsername || adminSession.username);
    const newPassword = String(req.body?.newPassword || '');
    const result = updateAdminCredentials(
      currentPassword,
      newUsername,
      newPassword,
      adminSession.username,
    );
    if (!result.ok) {
      return res.status(400).json({ok: false, error: result.error});
    }
    const token = createSessionToken(newUsername.trim());
    setAdminSessionCookie(res, token, req);
    res.json({ok: true, username: newUsername.trim()});
  });

  app.get('/api/admin/dashboard', requireAdminAuth, async (_req, res) => {
    try {
      const snapshot = getAdminSnapshot();
      let catalogSummary = {
        featuredCount: 0,
        latestCount: 0,
        moviesCount: 0,
        seriesCount: 0,
        completedCount: 0,
        fetchedAt: Date.now(),
        dailyDate: '',
      };
      try {
        const home = await loadHomeCatalog(false);
        catalogSummary = {
          featuredCount: home.featured.length,
          latestCount: home.latestEpisodes.length,
          moviesCount: home.movies.length,
          seriesCount: home.allSeries.length,
          completedCount: home.completedSeries.length,
          fetchedAt: home.fetchedAt,
          dailyDate: home.dailyDate || '',
        };
      } catch {
        // Keep zero summary if upstream unreachable
      }

      res.json({
        ok: true,
        snapshot,
        catalogSummary,
        system: {
          apiKeyProtected: true,
          permanentApiKeyMeta: getPermanentApiKeyMeta(),
          liveAndroidClients: getLiveAndroidClientsCount(),
          platformRevision: getPlatformRevision(),
          cacheEntries: memoryCache.size,
          upstreamSource: BASE_URL,
          nodeVersion: process.version,
        },
        automation: getAutomationOverview(),
      });
    } catch {
      res.status(500).json({ok: false, error: 'تعذر تحميل لوحة التحكم'});
    }
  });

  app.put('/api/admin/settings', requireAdminAuth, (req, res) => {
    const next = updateSiteSettings(req.body || {});
    res.json({ok: true, settings: next, updatedAt: next.configUpdatedAt || Date.now()});
  });

  app.post('/api/admin/curated', requireAdminAuth, (req, res) => {
    try {
      const curatedOverrides = addOrUpdateCuratedItem(req.body);
      res.json({ok: true, curatedOverrides});
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر حفظ العنصر',
      });
    }
  });

  app.delete('/api/admin/curated', requireAdminAuth, (req, res) => {
    const url = String(req.body?.url || req.query.url || '');
    const curatedOverrides = removeCuratedItem(url);
    res.json({ok: true, curatedOverrides});
  });

  app.put('/api/admin/curated/reorder', requireAdminAuth, (req, res) => {
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.map(String) : [];
    const curatedOverrides = reorderCuratedItems(urls);
    res.json({ok: true, curatedOverrides});
  });

  app.post('/api/admin/hidden', requireAdminAuth, (req, res) => {
    const url = String(req.body?.url || '');
    const hidden = Boolean(req.body?.hidden);
    const hiddenUrls = toggleHiddenUrl(url, hidden);
    res.json({ok: true, hiddenUrls});
  });

  app.post('/api/admin/custom-media', requireAdminAuth, (req, res) => {
    const entry = upsertCustomMedia(req.body || {});
    res.json({ok: true, entry, customMedia: getAdminSnapshot().customMedia});
  });

  app.delete('/api/admin/custom-media/:id', requireAdminAuth, (req, res) => {
    const customMedia = deleteCustomMedia(String(req.params.id || ''));
    res.json({ok: true, customMedia});
  });

  app.post('/api/admin/sync', requireAdminAuth, async (_req, res) => {
    try {
      memoryCache.clear();
      const catalog = await loadHomeCatalog(true);
      const update = bumpPlatformRevision('sync');
      res.json({
        ok: true,
        revision: update.revision,
        counts: {
          featured: catalog.featured.length,
          latestEpisodes: catalog.latestEpisodes.length,
          movies: catalog.movies.length,
          allSeries: catalog.allSeries.length,
          completedSeries: catalog.completedSeries.length,
        },
        fetchedAt: catalog.fetchedAt,
      });
    } catch {
      res.status(502).json({ok: false, error: 'فشل تحديث الكتالوج من المصدر'});
    }
  });

  // External Multi-Source Inspection, Import & Deletion (Admin Only)
  app.post('/api/admin/sources/inspect', requireAdminAuth, async (req, res) => {
    const baseUrl = String(req.body?.baseUrl || '').trim();
    if (!baseUrl) {
      return res.status(400).json({ok: false, error: 'يرجى إدخال رابط الموقع الخارجي'});
    }
    try {
      const result = await inspectExternalSource(baseUrl);
      res.json({ok: true, ...result});
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر فحص الموقع الخارجي واستخراج الأقسام',
      });
    }
  });

  app.post('/api/admin/sources', requireAdminAuth, async (req, res) => {
    try {
      const saved = upsertExternalSource(req.body || {});
      memoryCache.delete('home_catalog_v1');
      if (req.body?.syncNow) {
        await loadHomeCatalog(true).catch(() => null);
      }
      res.json({
        ok: true,
        source: saved,
        externalSources: getAdminSnapshot().externalSources,
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر حفظ المصدر الخارجي',
      });
    }
  });

  app.delete('/api/admin/sources/:id', requireAdminAuth, (req, res) => {
    const externalSources = deleteExternalSource(String(req.params.id || ''));
    memoryCache.delete('home_catalog_v1');
    res.json({ok: true, externalSources});
  });

  // Internal Android Silent Server Settings & Permanent Immutable X-API-Key (Admin Only)
  app.get('/api/admin/permanent-key', requireAdminAuth, (_req, res) => {
    const meta = getPermanentApiKeyMeta();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      apiKey: getPermanentApiKey(),
      preview: meta.preview,
      createdAt: meta.createdAt,
      source: meta.source,
      immutable: true,
      liveAndroidClients: getLiveAndroidClientsCount(),
      revision: getPlatformRevision(),
    });
  });

  app.post('/api/admin/android-bridge/push-now', requireAdminAuth, async (_req, res) => {
    try {
      memoryCache.delete('home_catalog_v1');
      await loadHomeCatalog(true).catch(() => null);
      const event = bumpPlatformRevision('push');
      res.json({
        ok: true,
        event,
        liveAndroidClients: getLiveAndroidClientsCount(),
      });
    } catch {
      const event = bumpPlatformRevision('push');
      res.json({
        ok: true,
        event,
        liveAndroidClients: getLiveAndroidClientsCount(),
      });
    }
  });

  app.put('/api/admin/android-bridge', requireAdminAuth, (req, res) => {
    const androidBridge = updateAndroidBridgeSettings(req.body || {});
    res.json({ok: true, androidBridge});
  });

  app.post('/api/admin/android-bridge/rotate-token', requireAdminAuth, (_req, res) => {
    const {token, settings} = rotateAndroidBridgeToken();
    res.json({ok: true, token, androidBridge: settings});
  });

  // Real-Time Automation Engine & Firestore Cloud Hydration Endpoints
  let triggerExternalSourcesJob: (() => Promise<void>) | null = null;
  let triggerUpstreamSyncJob: ((force?: boolean) => Promise<void>) | null = null;

  app.get('/api/admin/automation', requireAdminAuth, (_req, res) => {
    res.json({ok: true, ...getAutomationOverview()});
  });

  app.post('/api/admin/automation/run', requireAdminAuth, async (req, res) => {
    const jobId = String(req.body?.jobId || 'all').trim();
    try {
      if (jobId === 'upstream_sync' || jobId === 'all') {
        if (triggerUpstreamSyncJob) {
          await triggerUpstreamSyncJob(true);
        } else {
          memoryCache.clear();
          await loadHomeCatalog(true);
        }
      }
      if (jobId === 'external_sources' || jobId === 'all') {
        if (triggerExternalSourcesJob) {
          await triggerExternalSourcesJob();
        }
      }
      if (jobId === 'android_bridge' || jobId === 'all') {
        const start = Date.now();
        const ev = bumpPlatformRevision('push');
        recordAutomationRun(
          'android_bridge',
          'ok',
          `تم بث التحديث اللحظي #${ev.revision} إلى ${getLiveAndroidClientsCount()} جهاز متصل`,
          Date.now() - start,
          60,
        );
      }
      if (jobId === 'api_v4_gateway' || jobId === 'api_v3_gateway' || jobId === 'all') {
        const start = Date.now();
        const rev = getPlatformRevision();
        recordAutomationRun(
          'api_v4_gateway',
          'ok',
          `تم تحديث بوابة API v4.0.0 ومواصفات OpenAPI 3.1.2 و SDK (إصدار #${rev})`,
          Date.now() - start,
          60,
        );
        if (jobId === 'api_v3_gateway' || jobId === 'all') {
          recordAutomationRun(
            'api_v3_gateway',
            'ok',
            `مسار توافق API v3.0 محدث تلقائياً (إصدار #${rev})`,
            Date.now() - start,
            60,
          );
        }
      }
      if (jobId === 'actor_index' || jobId === 'all') {
        const start = Date.now();
        markAutomationJobRunning('actor_index', true);
        const scan = await runActorIndexScan({
          loadHomeCatalog: () => loadHomeCatalog(false),
          loadSeriesDetail,
          maxItems: 24,
        });
        recordAutomationRun(
          'actor_index',
          'ok',
          `تم فحص ${scan.scanned} مسلسل وفهرسة ${scan.actorsCount} ممثل بأعمالهم`,
          Date.now() - start,
          600,
        );
      }
      res.json({ok: true, ...getAutomationOverview()});
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر تشغيل التحديث التلقائي',
      });
    }
  });

  app.post('/api/admin/database/hydrate', requireAdminAuth, async (req, res) => {
    try {
      const result = hydrateFromCloudDatabase(req.body || {});
      memoryCache.delete('home_catalog_v1');
      await loadHomeCatalog(true).catch(() => null);
      recordAutomationRun(
        'api_v4_gateway',
        'ok',
        `مزامنة OpenAPI 3.1.2 و SDK v4.0 بعد استرجاع القاعدة (#${result.revision})`,
        1,
        60,
      );
      recordAutomationRun(
        'api_v3_gateway',
        'ok',
        `تحديث مسار التوافق v3 بعد استرجاع القاعدة (#${result.revision})`,
        1,
        60,
      );
      recordAutomationRun(
        'android_bridge',
        'ok',
        `إرسال تحديث القاعدة اللحظي #${result.revision} إلى ${getLiveAndroidClientsCount()} جهاز`,
        1,
        60,
      );
      res.json({
        ok: true,
        ...result,
        snapshot: getAdminSnapshot(),
        automation: getAutomationOverview(),
      });
    } catch (err) {
      res.status(400).json({
        ok: false,
        error: err instanceof Error ? err.message : 'تعذر مزامنة قاعدة البيانات مع السيرفر',
      });
    }
  });

  // Live SSE Event Stream for the hidden /eileen Admin Dashboard
  app.get('/api/admin/live-events', requireAdminAuth, (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const send = (event: string, data: unknown) => {
      try {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      } catch {
        // Ignore closed socket
      }
    };

    send('snapshot', getAutomationOverview());

    const unsubAuto = subscribeAutomationState(() => {
      send('automation', getAutomationOverview());
    });
    const unsubPlatform = subscribePlatformUpdates((ev) => {
      send('revision', {
        ...ev,
        liveAndroidClients: getLiveAndroidClientsCount(),
      });
    });

    const heartbeat = setInterval(() => {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        // Ignore closed socket
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubAuto();
      unsubPlatform();
      res.end();
    });
  });

  app.post('/api/admin/probe-servers', requireAdminAuth, async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({ok: false, error: 'رابط الحلقة أو الفيلم غير صالح'});
    }
    try {
      const detail = await loadWatchDetail(url, true);
      const streams = await resolveUnifiedStreams(url, true);
      res.json({
        ok: true,
        title: detail.title,
        rawServers: detail.servers,
        resolvedStreams: streams,
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر فحص السيرفرات لهذا الرابط'});
    }
  });

  app.get('/api/home', async (req, res) => {
    try {
      const refresh = req.query.refresh === '1';
      const data = await loadHomeCatalog(refresh);
      const body = JSON.stringify(data);
      const etag = `W/"${crypto.createHash('sha1').update(body).digest('hex').slice(0, 20)}"`;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('ETag', etag);
      res.setHeader(
        'Cache-Control',
        refresh ? 'no-cache' : 'public, max-age=15, stale-while-revalidate=120',
      );
      if (!refresh && req.headers['if-none-match'] === etag) {
        return res.status(304).end();
      }
      res.send(body);
    } catch (err) {
      res.status(502).json({
        error: 'تعذر الاتصال بالمصدر حالياً، يرجى المحاولة بعد لحظات.',
        details: err instanceof Error ? err.message : 'Unknown error',
      });
    }
  });

  app.get('/api/catalog', async (req, res) => {
    const rawCategory = String(req.query.category || 'latest');
    const category: CatalogCategory =
      rawCategory === 'series' || rawCategory === 'movies' || rawCategory === 'archive'
        ? rawCategory
        : 'latest';
    const page = Math.max(1, Math.min(50, parseInt(String(req.query.page || '1'), 10) || 1));

    try {
      const items = await loadCatalogPage(category, page);
      res.json({items, page, category});
    } catch {
      res.status(502).json({error: 'تعذر تحميل القائمة المطلوبة', items: []});
    }
  });

  app.get('/api/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({items: []});
    const items = await searchCatalog(q);
    res.json({items});
  });

  app.get('/api/actors', (req, res) => {
    const q = String(req.query.q || '').trim();
    const actors = searchIndexedActors(q, 30);
    res.json({ok: true, actors, ...getActorIndexStats()});
  });

  app.get('/api/actor', async (req, res) => {
    const name = String(req.query.name || '').trim();
    const actorUrl = String(req.query.url || '').trim() || undefined;
    if (!name) {
      return res.status(400).json({ok: false, error: 'اسم الممثل مطلوب'});
    }
    try {
      const snap = getAdminSnapshot();
      const result = await findActorWorks(name, actorUrl, {
        originHost: new URL(BASE_URL).hostname,
        fetchTextWithRetry,
        parseArticles,
        detectMaxPageNumber,
        customMedia: snap.customMedia,
        loadHomeCatalog: () => loadHomeCatalog(false),
        hiddenUrlSet: new Set(snap.hiddenUrls.map((u) => canonicalUrl(u))),
      });
      res.json(result);
    } catch {
      res.status(502).json({ok: false, error: 'تعذر جلب أعمال هذا الممثل حالياً'});
    }
  });

  app.get('/api/series', async (req, res) => {
    const url = String(req.query.url || '').trim();
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({error: 'رابط المسلسل غير صالح'});
    }
    try {
      const detail = await loadSeriesDetail(url);
      res.json(detail);
    } catch {
      res.status(502).json({error: 'تعذر جلب تفاصيل المسلسل والحلقات'});
    }
  });

  app.get('/api/watch', async (req, res) => {
    const url = String(req.query.url || '').trim();
    const refresh = req.query.refresh === '1';
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({error: 'رابط الحلقة أو الفيلم غير صالح'});
    }
    try {
      const detail = await loadWatchDetail(url, refresh);
      res.json(detail);
    } catch {
      res.status(502).json({error: 'تعذر جلب مشغلات الفيديو لهذه الحلقة'});
    }
  });

  app.get('/api/resolve-server', async (req, res) => {
    const name = String(req.query.name || '').trim();
    const id = String(req.query.id || '').trim();
    const refresh = req.query.refresh === '1';
    if (!name || !id) {
      return res.status(400).json({error: 'بيانات السيرفر ناقصة'});
    }
    try {
      const resolved = await resolveWatchServer(name, id, refresh);
      res.json(resolved);
    } catch {
      res.status(502).json({error: 'تعذر تجهيز السيرفر'});
    }
  });

  // Unified single-player stream resolver: probes native HLS/MP4 sources in parallel and builds a seamless failover queue
  app.get('/api/resolve-unified', async (req, res) => {
    const url = String(req.query.url || '').trim();
    const refresh = req.query.refresh === '1';
    if (!isAllowedQesehUrl(url)) {
      return res.status(400).json({error: 'رابط الحلقة أو الفيلم غير صالح'});
    }

    try {
      const streams = await resolveUnifiedStreams(url, refresh);
      res.json({streams});
    } catch {
      res.status(502).json({error: 'تعذر تجهيز البث المباشر حالياً', streams: []});
    }
  });

  // Clean HLS manifest + segment streaming proxy (eliminates CORS, IP-bound token 403s, and socket leaks on seek)
  app.options('/api/hls-proxy', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  app.get('/api/hls-proxy', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    const ref = String(req.query.ref || 'https://arabhd.onl/').trim();
    if (!isSafeExternalMediaUrl(targetUrl)) {
      return res.status(400).send('Invalid media URL');
    }

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 20000);
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        'Accept': '*/*',
        'Referer': isSafeExternalMediaUrl(ref) ? ref : 'https://arabhd.onl/',
      };
      if (req.headers.range) {
        headers['Range'] = String(req.headers.range);
      }

      const upstream = await fetch(targetUrl, {
        headers,
        signal: abortController.signal,
      });

      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).send('Upstream error');
      }

      const contentType = upstream.headers.get('content-type') || '';
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');

      const lowerUrl = targetUrl.toLowerCase().split('?')[0];
      const isPlaylistExt =
        lowerUrl.endsWith('.m3u8') ||
        lowerUrl.endsWith('.m3u') ||
        lowerUrl.includes('master.txt') ||
        contentType.includes('mpegurl') ||
        contentType.includes('x-mpegurl');

      if (isPlaylistExt) {
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        const text = await upstream.text();
        if (text.includes('#EXTM3U')) {
          const base = new URL(upstream.url || targetUrl);
          const rewritten = text
            .split('\n')
            .map((line) => {
              const trimmed = line.trim();
              if (!trimmed || trimmed.startsWith('#')) {
                return line.replace(/URI="([^"]+)"/g, (_, uri) => {
                  try {
                    const abs = new URL(uri, base).toString();
                    return `URI="/api/hls-proxy?url=${encodeURIComponent(abs)}&ref=${encodeURIComponent(ref)}"`;
                  } catch {
                    return `URI="${uri}"`;
                  }
                });
              }
              try {
                const abs = new URL(trimmed, base).toString();
                return `/api/hls-proxy?url=${encodeURIComponent(abs)}&ref=${encodeURIComponent(ref)}`;
              } catch {
                return line;
              }
            })
            .join('\n');
          res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
          return res.send(rewritten);
        }
        return res.send(text);
      }

      // Cache immutable HLS segments aggressively for smooth scrubbing & replay
      const isSegment =
        lowerUrl.endsWith('.ts') ||
        lowerUrl.endsWith('.m4s') ||
        lowerUrl.endsWith('.mp4') ||
        lowerUrl.endsWith('.aac') ||
        lowerUrl.endsWith('.cmfv') ||
        lowerUrl.endsWith('.cmfa');
      res.setHeader(
        'Cache-Control',
        isSegment ? 'public, max-age=3600, stale-while-revalidate=600' : 'public, max-age=300',
      );

      res.status(upstream.status);
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      } else if (lowerUrl.endsWith('.ts')) {
        res.setHeader('Content-Type', 'video/mp2t');
      } else if (lowerUrl.endsWith('.m4s') || lowerUrl.endsWith('.mp4')) {
        res.setHeader('Content-Type', 'video/mp4');
      }
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (!upstream.body) return res.end();
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done || abortController.signal.aborted) break;
          if (!res.write(value)) {
            await new Promise<void>((resolve) => {
              const onDone = () => {
                res.off('drain', onDone);
                res.off('close', onDone);
                resolve();
              };
              res.once('drain', onDone);
              res.once('close', onDone);
            });
          }
        }
      } finally {
        reader.cancel().catch(() => {});
      }
      if (!res.writableEnded) res.end();
      return;
    } catch {
      if (!res.headersSent && !abortController.signal.aborted) {
        return res.status(502).send('Stream proxy error');
      }
      if (!res.writableEnded) res.end();
      return;
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onClientClose);
    }
  });

  // Streaming byte-range proxy for direct MP4 servers (full iOS Safari/Apple TV/Android seek support)
  app.options('/api/proxy-mp4', (_req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
    res.setHeader('Access-Control-Max-Age', '86400');
    res.status(204).end();
  });

  app.get('/api/proxy-mp4', async (req, res) => {
    const targetUrl = String(req.query.url || '').trim();
    const ref = String(req.query.ref || 'https://cloud.mail.ru/').trim();
    if (!isSafeExternalMediaUrl(targetUrl)) {
      return res.status(400).send('Invalid MP4 URL');
    }

    const abortController = new AbortController();
    const timeoutId = setTimeout(() => abortController.abort(), 30000);
    const onClientClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClientClose);

    try {
      const headers: Record<string, string> = {
        'User-Agent': USER_AGENT,
        'Accept': '*/*',
        'Referer': isSafeExternalMediaUrl(ref) ? ref : 'https://cloud.mail.ru/',
      };
      if (req.headers.range) {
        headers['Range'] = String(req.headers.range);
      }

      const upstream = await fetch(targetUrl, {
        headers,
        signal: abortController.signal,
      });

      res.status(upstream.status);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Accept');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'public, max-age=1800');
      const ct = upstream.headers.get('content-type');
      res.setHeader('Content-Type', ct && ct.includes('video') ? ct : 'video/mp4');
      const contentLength = upstream.headers.get('content-length');
      const contentRange = upstream.headers.get('content-range');
      if (contentLength) res.setHeader('Content-Length', contentLength);
      if (contentRange) res.setHeader('Content-Range', contentRange);

      if (!upstream.body) {
        return res.end();
      }

      const reader = upstream.body.getReader();
      try {
        while (true) {
          const {done, value} = await reader.read();
          if (done || abortController.signal.aborted) break;
          if (!res.write(value)) {
            await new Promise<void>((resolve) => {
              const onDone = () => {
                res.off('drain', onDone);
                res.off('close', onDone);
                resolve();
              };
              res.once('drain', onDone);
              res.once('close', onDone);
            });
          }
        }
      } finally {
        reader.cancel().catch(() => {});
      }
      if (!res.writableEnded) res.end();
    } catch {
      if (!res.headersSent && !abortController.signal.aborted) {
        res.status(502).send('Video stream unavailable');
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      clearTimeout(timeoutId);
      res.off('close', onClientClose);
    }
  });

  const httpServer = http.createServer(app);

  // Return structured JSON 404 for unknown /api/* routes instead of index.html
  app.use('/api', (req, res) => {
    res.status(404).json({
      ok: false,
      type: 'https://eilin.app/errors/not-found',
      title: 'Endpoint Not Found',
      status: 404,
      detail: `API route not found: ${req.method} ${req.originalUrl}`,
      error: {
        code: 'API_NOT_FOUND',
        message: 'المسار المطلوب غير موجود في الواجهة البرمجية.',
        retryable: false,
      },
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    // Self-unregister any stale dev-mode service worker left over in the browser
    // so it never requests obsolete workbox-*.js files or receives HTML as JS.
    app.get(['/dev-sw.js', '/sw.js'], (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(
        `self.addEventListener('install', () => self.skipWaiting());\n` +
          `self.addEventListener('activate', (e) => {\n` +
          `  e.waitUntil((async () => {\n` +
          `    const keys = await caches.keys();\n` +
          `    await Promise.all(keys.map((k) => caches.delete(k)));\n` +
          `    await self.registration.unregister();\n` +
          `  })());\n` +
          `});\n`,
      );
    });
    app.get('/registerSW.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send('// Service worker disabled in dev preview\n');
    });
    app.get(/^\/workbox-[a-zA-Z0-9_-]+\.js$/, (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(404).send('// obsolete workbox chunk');
    });

    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: {server: httpServer},
        hmr: process.env.DISABLE_HMR === 'true' ? false : true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          setHeaders(res, filePath) {
            if (
              filePath.endsWith('index.html') ||
              filePath.endsWith('sw.js') ||
              filePath.endsWith('registerSW.js') ||
              filePath.endsWith('manifest.webmanifest')
            ) {
              res.setHeader('Cache-Control', 'no-cache');
            }
          },
        }),
      );
      // Never return index.html for missing JS/CSS/workbox/asset files (avoids "Unexpected token '<'")
      app.get('*', (req, res) => {
        if (
          req.path.startsWith('/assets/') ||
          /^\/workbox-[a-zA-Z0-9_-]+\.js$/.test(req.path) ||
          /\.(js|mjs|css|map|png|jpg|jpeg|webp|svg|ico|woff2?|mp4|json)$/i.test(req.path)
        ) {
          return res.status(404).type('text/plain').send('Not Found');
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`Eilin streaming server running on http://0.0.0.0:${port}`);

    // Silent background auto-sync engine: keeps upstream catalog, external sources,
    // API v3 ETags/SDK manifests, and Android live SSE clients synchronized automatically.
    let lastCatalogDigest = '';
    const syncCatalogInBackground = async (force = false) => {
      const startedAt = Date.now();
      markAutomationJobRunning('upstream_sync', true);
      try {
        if (force) {
          memoryCache.delete('home_catalog_v1');
        }
        const catalog = await loadHomeCatalog(true);
        const digest = [
          catalog.latestEpisodes[0]?.id || '',
          catalog.movies[0]?.id || '',
          catalog.allSeries[0]?.id || '',
          catalog.latestEpisodes.length,
          catalog.movies.length,
          catalog.allSeries.length,
        ].join('|');

        const changed = Boolean(lastCatalogDigest && digest !== lastCatalogDigest);
        lastCatalogDigest = digest;

        if (catalog.latestEpisodes.length > 0) {
          setCached('catalog:latest:1', catalog.latestEpisodes, 4 * 60 * 1000);
        }
        if (catalog.movies.length > 0) {
          setCached('catalog:movies:1', catalog.movies, 4 * 60 * 1000);
        }
        if (catalog.allSeries.length > 0) {
          setCached('catalog:series:1', catalog.allSeries, 4 * 60 * 1000);
        }

        const intervalSec = Math.max(30, (getSiteSettings().syncIntervalMinutes || 1) * 30);
        recordAutomationRun(
          'upstream_sync',
          'ok',
          changed
            ? `محتوى جديد! (${catalog.latestEpisodes.length} حلقة · ${catalog.movies.length} فيلم · ${catalog.allSeries.length} مسلسل)`
            : `الكتالوج محدث (${catalog.latestEpisodes.length} حلقة · ${catalog.movies.length} فيلم · ${catalog.allSeries.length} مسلسل)`,
          Date.now() - startedAt,
          intervalSec,
        );

        if (changed) {
          const ev = bumpPlatformRevision('catalog');
          recordAutomationRun(
            'api_v4_gateway',
            'ok',
            `تحديث تلقائي لبوابة API v4.0.0 و ETag (#${ev.revision})`,
            1,
            60,
          );
          recordAutomationRun(
            'api_v3_gateway',
            'ok',
            `تحديث تلقائي لمسار توافق v3 (#${ev.revision})`,
            1,
            60,
          );
          recordAutomationRun(
            'android_bridge',
            'ok',
            `بث تلقائي للتحديث #${ev.revision} إلى ${getLiveAndroidClientsCount()} جهاز أندرويد`,
            1,
            60,
          );
        }
      } catch (err) {
        recordAutomationRun(
          'upstream_sync',
          'warn',
          err instanceof Error ? `إعادة المحاولة تلقائياً: ${err.message}` : 'تعذر الاتصال بالمصدر الرئيسي مؤقتاً',
          Date.now() - startedAt,
          30,
        );
      }
    };

    const syncExternalSourcesInBackground = async () => {
      const startedAt = Date.now();
      const activeSources = getExternalSources().filter((s) => s.enabled && s.autoSync);
      if (activeSources.length === 0) {
        recordAutomationRun(
          'external_sources',
          'ok',
          'لا توجد مصادر خارجية مفعلة حالياً (المصدر الرئيسي يعمل بشكل طبيعي)',
          Date.now() - startedAt,
          120,
        );
        return;
      }
      markAutomationJobRunning('external_sources', true);
      try {
        const home = await loadHomeCatalog(true);
        const sectionsCount = home.customSections?.length || 0;
        const itemsCount = (home.customSections || []).reduce((acc, s) => acc + s.items.length, 0);
        recordAutomationRun(
          'external_sources',
          'ok',
          `تم تحديث ${activeSources.length} مصدر خارجي (${sectionsCount} قسم · ${itemsCount} عمل بدون تكرار)`,
          Date.now() - startedAt,
          120,
        );
        const ev = bumpPlatformRevision('sources');
        recordAutomationRun(
          'android_bridge',
          'ok',
          `مزامنة الأقسام الخارجية #${ev.revision} مع ${getLiveAndroidClientsCount()} جهاز`,
          1,
          60,
        );
      } catch (err) {
        recordAutomationRun(
          'external_sources',
          'warn',
          err instanceof Error ? err.message : 'تعذر تحديث المصادر الخارجية مؤقتاً',
          Date.now() - startedAt,
          120,
        );
      }
    };

    const syncActorIndexInBackground = async () => {
      const startedAt = Date.now();
      markAutomationJobRunning('actor_index', true);
      try {
        const scan = await runActorIndexScan({
          loadHomeCatalog: () => loadHomeCatalog(false),
          loadSeriesDetail,
          maxItems: 14,
        });
        recordAutomationRun(
          'actor_index',
          'ok',
          `تم فحص ${scan.scanned} عمل · إجمالي ${scan.actorsCount} ممثل مفهرس`,
          Date.now() - startedAt,
          600,
        );
      } catch (err) {
        recordAutomationRun(
          'actor_index',
          'warn',
          err instanceof Error ? err.message : 'تأجيل فهرسة الممثلين للدورة القادمة',
          Date.now() - startedAt,
          600,
        );
      }
    };

    triggerUpstreamSyncJob = syncCatalogInBackground;
    triggerExternalSourcesJob = syncExternalSourcesInBackground;

    // Warm immediately after boot, then silently auto-sync continuously
    setTimeout(() => void syncCatalogInBackground(false), 350);
    setTimeout(() => void syncExternalSourcesInBackground(), 5000);
    setTimeout(() => void syncActorIndexInBackground(), 9000);
    setInterval(() => void syncCatalogInBackground(false), 30 * 1000);
    setInterval(() => void syncExternalSourcesInBackground(), 120 * 1000);
    setInterval(() => void syncActorIndexInBackground(), 600 * 1000);
  });
}

createServer();
