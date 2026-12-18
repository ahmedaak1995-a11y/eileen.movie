import crypto from 'crypto';
import express, {type Request, type Response, type Router} from 'express';
import type {
  AndroidBridgeSettings,
  HomeCatalog,
  MediaItem,
  ResolvedStream,
  SeriesDetail,
  SiteSettings,
  WatchDetail,
} from '../src/types.ts';
import type {PlatformUpdateEvent} from './adminStore.ts';
import type {CatalogCategory} from './apiV1.ts';

export interface AndroidBridgeDeps {
  isAllowedUrl: (rawUrl: string) => boolean;
  loadHomeCatalog: (bypassCache?: boolean) => Promise<HomeCatalog>;
  loadCatalogPage: (category: CatalogCategory, page: number) => Promise<MediaItem[]>;
  searchCatalog: (query: string) => Promise<MediaItem[]>;
  loadSeriesDetail: (url: string) => Promise<SeriesDetail>;
  loadWatchDetail: (url: string, bypassCache?: boolean) => Promise<WatchDetail>;
  resolveUnifiedStreams: (url: string, bypassCache?: boolean) => Promise<ResolvedStream[]>;
  getSiteSettings: () => SiteSettings;
  getAndroidBridgeSettings: () => AndroidBridgeSettings;
  verifyAndroidBridgeToken: (token: string) => boolean;
  getPlatformRevision: () => number;
  subscribePlatformUpdates: (listener: (ev: PlatformUpdateEvent) => void) => () => void;
}

const VALID_CATEGORIES = new Set<CatalogCategory>(['latest', 'series', 'movies', 'archive']);

function sanitizeOrigin(req: Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
    try {
      const u = new URL(configuredAppUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return `${u.protocol}//${u.host}`;
      }
    } catch {
      // Fallback
    }
  }
  const rawHost = String(req.get('x-forwarded-host') || req.get('host') || 'localhost:3000')
    .split(',')[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  const rawProto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isLocal = safeHost.startsWith('localhost') || safeHost.startsWith('127.0.0.1');
  const safeProto = rawProto === 'https' || (!isLocal && rawProto !== 'http') ? 'https' : 'http';
  return `${safeProto}://${safeHost}`;
}

function makeAbs(origin: string, maybeRel?: string): string | null {
  if (!maybeRel) return null;
  if (maybeRel.startsWith('http://') || maybeRel.startsWith('https://')) return maybeRel;
  if (maybeRel.startsWith('/')) return `${origin}${maybeRel}`;
  return `${origin}/${maybeRel}`;
}

function proxyImg(origin: string, abs: string | null): string | null {
  if (!abs) return null;
  if ((abs.startsWith('http://') || abs.startsWith('https://')) && !abs.startsWith(origin)) {
    return `${origin}/api/image-proxy?url=${encodeURIComponent(abs)}`;
  }
  return abs;
}

function formatAndroidItem(item: MediaItem, origin: string) {
  const absPoster = makeAbs(origin, item.poster);
  const absWide = makeAbs(origin, item.widePoster) || absPoster;
  return {
    id: item.id,
    title: item.title,
    type: item.type,
    poster: absPoster,
    widePoster: absWide,
    imageProxyUrl: proxyImg(origin, absPoster),
    episodeNumber: item.episodeNumber || null,
    badge: item.badge || null,
    sourceName: item.sourceName || 'ايلين',
    description: item.description || null,
    detailEndpoint:
      item.type === 'series'
        ? `${origin}/api/android/series/${item.id}`
        : `${origin}/api/android/stream-bundle/${item.id}`,
    streamEndpoint:
      item.type === 'series' ? null : `${origin}/api/android/stream-bundle/${item.id}`,
    embedPlayerUrl:
      item.type === 'series' ? null : `${origin}/?embed=1&id=${encodeURIComponent(item.id)}`,
  };
}

function formatAndroidStream(stream: ResolvedStream, origin: string) {
  const absUrl = makeAbs(origin, stream.url);
  const absProxy = makeAbs(origin, stream.proxyUrl);
  const absEmbed = makeAbs(origin, stream.embedUrl);
  const isDirect = stream.mode === 'hls' || stream.mode === 'mp4';
  const playbackUrl =
    stream.mode === 'hls'
      ? (stream.preferProxy && absProxy ? absProxy : absUrl) || absProxy || absEmbed
      : absUrl || absProxy || absEmbed;

  return {
    server: stream.name,
    label: stream.label || stream.name,
    mode: stream.mode,
    quality: stream.quality || (stream.mode === 'hls' ? 'Multi-HD HLS' : 'HD'),
    isAdFree: stream.isAdFree ?? true,
    isDirectPlayable: isDirect,
    requiresWebView: stream.mode === 'iframe',
    playbackUrl,
    directUrl: stream.mode === 'hls' || stream.mode === 'iframe' ? absUrl : null,
    proxyUrl: absProxy || (stream.mode === 'mp4' ? absUrl : null),
    embedUrl: absEmbed || null,
    headers: isDirect
      ? {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          Referer: `${origin}/`,
        }
      : null,
  };
}

function safeEqualKey(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function createAndroidBridgeRouter(deps: AndroidBridgeDeps): Router {
  const router = express.Router();

  router.use((req, res, next) => {
    const bridge = deps.getAndroidBridgeSettings();
    const globalApiKey = (process.env.EILIN_API_KEY || '').trim();
    const authRequired = bridge.requireToken || globalApiKey.length > 0;
    const reqOrigin = req.get('origin');
    const hostOrigin = sanitizeOrigin(req);

    res.setHeader('X-Eilin-Android-Bridge', '2.0');

    if (!authRequired) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (reqOrigin && reqOrigin === hostOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, X-Android-Key, X-API-Key, Authorization, If-None-Match',
    );

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(405).json({ok: false, error: 'GET only'});
    }
    if (!bridge.enabled) {
      return res.status(503).json({
        ok: false,
        error: 'تم إيقاف خادم المزامنة الصامت لتطبيق الأندرويد مؤقتاً من لوحة التحكم',
      });
    }
    next();
  });

  // Public bridge ping / status (safe metadata only)
  router.get('/status', (req, res) => {
    const origin = sanitizeOrigin(req);
    const bridge = deps.getAndroidBridgeSettings();
    res.json({
      ok: true,
      enabled: bridge.enabled,
      packageName: bridge.packageName,
      revision: deps.getPlatformRevision(),
      silentSyncIntervalMinutes: bridge.silentSyncIntervalMinutes,
      requireToken: bridge.requireToken || Boolean((process.env.EILIN_API_KEY || '').trim()),
      endpoints: {
        manifest: `${origin}/api/android/manifest`,
        silentSync: `${origin}/api/android/silent-sync`,
        liveSse: `${origin}/api/android/live`,
        streamBundle: `${origin}/api/android/stream-bundle/{id}`,
        series: `${origin}/api/android/series/{id}`,
      },
    });
  });

  // Downloadable Android project files (also accessible inside /eileen)
  router.get('/sdk/:file', (req, res) => {
    const origin = sanitizeOrigin(req);
    const file = String(req.params.file || '').trim();
    const bridge = deps.getAndroidBridgeSettings();
    const settings = deps.getSiteSettings();
    const authNeeded = bridge.requireToken || Boolean((process.env.EILIN_API_KEY || '').trim());

    if (file === 'eilin-android-config.json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="eilin-android-config.json"');
      }
      return res.send(
        JSON.stringify(
          {
            packageName: bridge.packageName,
            siteName: settings.siteName,
            baseUrl: `${origin}/api/android/`,
            apiV2BaseUrl: `${origin}/api/v2/`,
            silentSyncUrl: `${origin}/api/android/silent-sync`,
            liveSseUrl: `${origin}/api/android/live`,
            manifestUrl: `${origin}/api/android/manifest`,
            embedPlayerTemplate: `${origin}/?embed=1&id={id}`,
            silentSyncIntervalMinutes: bridge.silentSyncIntervalMinutes,
            authRequired: authNeeded,
            authHeader: 'X-Android-Key',
            assets: {
              logoUrl: `${origin}/assets/eilin-logo-cutout.png`,
              icon512Url: `${origin}/assets/eilin-icon-512.png`,
              splashBackdropUrl: `${origin}/assets/splash-backdrop-4k.jpg`,
            },
          },
          null,
          2,
        ),
      );
    }

    if (file === 'EilinSilentSyncWorker.kt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="EilinSilentSyncWorker.kt"');
      }
      return res.send(`// Eilin Internal Silent Sync Worker & Live Bridge for Android / Android TV
// Package: ${bridge.packageName}
// Base URL: ${origin}/api/android/

package ${bridge.packageName}.sync

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

class EilinSilentSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences("eilin_silent_cache", Context.MODE_PRIVATE)
        val lastRev = prefs.getLong("revision", 0L)
        val androidKey = prefs.getString("android_bridge_key", null)

        val client = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()

        val url = "${origin}/api/android/silent-sync?since=\$lastRev"
        val reqBuilder = Request.Builder().url(url).header("Accept", "application/json")
        if (!androidKey.isNullOrBlank()) {
            reqBuilder.header("X-Android-Key", androidKey)
        }

        return try {
            client.newCall(reqBuilder.build()).execute().use { res ->
                if (!res.isSuccessful) return Result.retry()
                val bodyStr = res.body?.string() ?: return Result.success()
                val json = JSONObject(bodyStr)
                if (json.optBoolean("ok") && json.optBoolean("changed")) {
                    val newRev = json.optLong("revision", lastRev)
                    prefs.edit()
                        .putLong("revision", newRev)
                        .putString("catalog_snapshot_json", bodyStr)
                        .putLong("synced_at", System.currentTimeMillis())
                        .apply()
                }
            }
            Result.success()
        } catch (e: Exception) {
            Log.w("EilinSilentSync", "Silent retry scheduled", e)
            Result.retry()
        }
    }

    companion object {
        private const val WORK_NAME = "eilin_silent_background_sync"

        fun schedule(context: Context, intervalMinutes: Long = ${Math.max(15, bridge.silentSyncIntervalMinutes)}) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<EilinSilentSyncWorker>(
                intervalMinutes.coerceAtLeast(15L),
                TimeUnit.MINUTES
            ).setConstraints(constraints).build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                req
            )
        }
    }
}
`);
    }

    return res.status(404).json({ok: false, error: 'Android SDK file not found'});
  });

  // Token guard when Android pairing token or EILIN_API_KEY is enabled
  router.use((req, res, next) => {
    const bridge = deps.getAndroidBridgeSettings();
    const globalApiKey = (process.env.EILIN_API_KEY || '').trim();
    if (!bridge.requireToken && !globalApiKey) return next();

    const headerAndroid = String(req.get('x-android-key') || '').trim();
    const headerApi = String(req.get('x-api-key') || '').trim();
    const authHeader = String(req.get('authorization') || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const queryToken = String(req.query.token || req.query.api_key || '').trim();
    const provided = headerAndroid || headerApi || bearer || queryToken;

    const validAndroid =
      bridge.hasToken && provided ? deps.verifyAndroidBridgeToken(provided) : false;
    const validGlobal =
      globalApiKey && provided ? safeEqualKey(provided, globalApiKey) : false;

    if (!validAndroid && !validGlobal) {
      return res.status(401).json({
        ok: false,
        error: 'مفتاح الربط للأندرويد غير صالح أو مفقود (X-Android-Key)',
      });
    }
    next();
  });

  function buildManifest(origin: string) {
    const settings = deps.getSiteSettings();
    const bridge = deps.getAndroidBridgeSettings();
    const revision = deps.getPlatformRevision();
    return {
      revision,
      packageName: bridge.packageName,
      minVersionCode: bridge.minVersionCode,
      silentSyncIntervalMinutes: bridge.silentSyncIntervalMinutes,
      otaBanner: bridge.otaBanner || settings.externalAppBanner,
      branding: {
        siteName: settings.siteName,
        tagline: settings.tagline,
        logoUrl: `${origin}/assets/eilin-logo-cutout.png`,
        watermarkLogoUrl: `${origin}/assets/eilin-logo-cutout.png`,
        icon512Url: `${origin}/assets/eilin-icon-512.png`,
        icon192Url: `${origin}/assets/eilin-icon-192.png`,
        splashBackdropUrl: `${origin}/assets/splash-backdrop-4k.jpg`,
      },
      player: {
        autoPlayNextEpisode: settings.autoPlayNextEpisode,
        showWatermark: settings.showPlayerWatermark,
        watermarkPosition: settings.watermarkPosition,
        watermarkLogoUrl: `${origin}/assets/eilin-logo-cutout.png`,
        embedUrlTemplate: `${origin}/?embed=1&id={id}`,
      },
      theme: {
        background: '#07080D',
        surface: '#10121B',
        accentAmber: '#FB923C',
        accentRose: '#F43F5E',
      },
    };
  }

  router.get('/manifest', (req, res) => {
    const origin = sanitizeOrigin(req);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ok: true, data: buildManifest(origin)});
  });

  // Silent Differential Sync Endpoint for Android App
  router.get('/silent-sync', async (req, res) => {
    const origin = sanitizeOrigin(req);
    const revision = deps.getPlatformRevision();
    const since = Number(req.query.since || 0);
    const forceRefresh = req.query.refresh === '1';
    const bridge = deps.getAndroidBridgeSettings();

    if (!forceRefresh && since > 0 && since === revision) {
      res.setHeader('Cache-Control', 'no-cache');
      return res.json({
        ok: true,
        changed: false,
        revision,
        syncIntervalMinutes: bridge.silentSyncIntervalMinutes,
      });
    }

    try {
      const catalog = await deps.loadHomeCatalog(forceRefresh);
      const manifest = buildManifest(origin);
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        ok: true,
        changed: true,
        revision,
        syncIntervalMinutes: bridge.silentSyncIntervalMinutes,
        manifest,
        catalog: {
          dailyDate: catalog.dailyDate || null,
          fetchedAt: catalog.fetchedAt,
          featured: catalog.featured.map((i) => formatAndroidItem(i, origin)),
          latestEpisodes: catalog.latestEpisodes.map((i) => formatAndroidItem(i, origin)),
          movies: catalog.movies.map((i) => formatAndroidItem(i, origin)),
          series: catalog.allSeries.map((i) => formatAndroidItem(i, origin)),
          completedSeries: catalog.completedSeries.map((i) => formatAndroidItem(i, origin)),
          customSections: (catalog.customSections || []).map((sec) => ({
            id: sec.id,
            title: sec.title,
            subtitle: sec.subtitle || '',
            sourceName: sec.sourceName || 'ايلين',
            items: sec.items.map((i) => formatAndroidItem(i, origin)),
          })),
        },
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر إتمام المزامنة الصامتة حالياً'});
    }
  });

  // Live SSE Silent Push Stream for Android
  router.get('/live', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const push = (evName: string, payload: unknown) => {
      res.write(`event: ${evName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    push('ready', {
      ok: true,
      revision: deps.getPlatformRevision(),
      timestamp: Date.now(),
    });

    const unsub = deps.subscribePlatformUpdates((ev) => {
      push('sync', ev);
    });

    const ping = setInterval(() => {
      res.write(`: ping ${Date.now()}\n\n`);
    }, 25000);

    req.on('close', () => {
      clearInterval(ping);
      unsub();
      res.end();
    });
  });

  function decodeItemUrl(pathId?: string, queryUrl?: unknown): string | null {
    const rawUrl = typeof queryUrl === 'string' ? queryUrl.trim() : '';
    if (rawUrl) return deps.isAllowedUrl(rawUrl) ? rawUrl : null;
    const rawId = (pathId || '').trim();
    if (!rawId || rawId.length > 2048) return null;
    try {
      const decoded = Buffer.from(rawId, 'base64url').toString('utf8').trim();
      return deps.isAllowedUrl(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  router.get('/series/:id', async (req, res) => {
    const targetUrl = decodeItemUrl(String(req.params.id || ''), req.query.url);
    if (!targetUrl) return res.status(400).json({ok: false, error: 'معرف المسلسل غير صالح'});
    try {
      const origin = sanitizeOrigin(req);
      const detail = await deps.loadSeriesDetail(targetUrl);
      const absCover = makeAbs(origin, detail.cover);
      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          cover: absCover,
          coverProxyUrl: proxyImg(origin, absCover),
          story: detail.story || '',
          cast: detail.cast,
          episodes: detail.episodes.map((ep) => formatAndroidItem(ep, origin)),
        },
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر جلب تفاصيل المسلسل'});
    }
  });

  router.get('/stream-bundle/:id', async (req, res) => {
    const targetUrl = decodeItemUrl(String(req.params.id || ''), req.query.url);
    if (!targetUrl) return res.status(400).json({ok: false, error: 'معرف الحلقة أو الفيلم غير صالح'});
    try {
      const origin = sanitizeOrigin(req);
      const refresh = req.query.refresh === '1';
      const [detail, rawStreams] = await Promise.all([
        deps.loadWatchDetail(targetUrl, refresh),
        deps.resolveUnifiedStreams(targetUrl, refresh),
      ]);
      const streams = rawStreams.map((s) => formatAndroidStream(s, origin));
      const bestDirect = streams.find((s) => s.isDirectPlayable && s.playbackUrl) || null;
      const embedFallback = streams.find((s) => s.requiresWebView && s.playbackUrl) || null;
      const absPoster = makeAbs(origin, detail.poster);
      const settings = deps.getSiteSettings();

      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          type: detail.type,
          poster: absPoster,
          posterProxyUrl: proxyImg(origin, absPoster),
          story: detail.story || '',
          cast: detail.cast,
          episodeNumber: detail.episodeNumber || null,
          prevEpisode: detail.prevEpisode ? formatAndroidItem(detail.prevEpisode, origin) : null,
          nextEpisode: detail.nextEpisode ? formatAndroidItem(detail.nextEpisode, origin) : null,
          episodes: detail.episodes.map((ep) => formatAndroidItem(ep, origin)),
          embedPlayerUrl: `${origin}/?embed=1&id=${encodeURIComponent(Buffer.from(detail.url).toString('base64url'))}`,
          playerBrand: {
            watermarkLogoUrl: `${origin}/assets/eilin-logo-cutout.png`,
            showWatermark: settings.showPlayerWatermark,
            watermarkPosition: settings.watermarkPosition,
            autoPlayNextEpisode: settings.autoPlayNextEpisode,
          },
          primary: bestDirect || streams[0] || null,
          bestDirectStream: bestDirect,
          embedFallback,
          streams,
        },
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر تجهيز حزمة البث للأندرويد'});
    }
  });

  router.get('/catalog/:category', async (req, res) => {
    const category = String(req.params.category || 'latest') as CatalogCategory;
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ok: false, error: 'Invalid category'});
    }
    const page = Math.max(1, Math.min(50, parseInt(String(req.query.page || '1'), 10) || 1));
    try {
      const origin = sanitizeOrigin(req);
      const items = await deps.loadCatalogPage(category, page);
      res.json({
        ok: true,
        page,
        items: items.map((i) => formatAndroidItem(i, origin)),
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر جلب القسم'});
    }
  });

  router.get('/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) return res.status(400).json({ok: false, error: 'Missing query q'});
    try {
      const origin = sanitizeOrigin(req);
      const items = await deps.searchCatalog(q);
      res.json({
        ok: true,
        query: q,
        items: items.map((i) => formatAndroidItem(i, origin)),
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر إتمام البحث'});
    }
  });

  return router;
}
