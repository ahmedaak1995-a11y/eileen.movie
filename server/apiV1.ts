import crypto from 'crypto';
import express, {type NextFunction, type Request, type Response, type Router} from 'express';
import type {
  HomeCatalog,
  MediaItem,
  ResolvedStream,
  SeriesDetail,
  WatchDetail,
} from '../src/types.ts';

export type CatalogCategory = 'latest' | 'series' | 'movies' | 'archive';

export interface ApiV1Deps {
  isAllowedQesehUrl: (rawUrl: string) => boolean;
  loadHomeCatalog: (bypassCache?: boolean) => Promise<HomeCatalog>;
  loadCatalogPage: (category: CatalogCategory, page: number) => Promise<MediaItem[]>;
  searchCatalog: (query: string) => Promise<MediaItem[]>;
  loadSeriesDetail: (url: string) => Promise<SeriesDetail>;
  loadWatchDetail: (url: string, bypassCache?: boolean) => Promise<WatchDetail>;
  resolveUnifiedStreams: (url: string, bypassCache?: boolean) => Promise<ResolvedStream[]>;
}

const VALID_CATEGORIES = new Set<CatalogCategory>(['latest', 'series', 'movies', 'archive']);

const CATEGORY_INFO: Record<
  CatalogCategory,
  {title: string; description: string}
> = {
  latest: {
    title: 'أحدث الحلقات',
    description: 'آخر الحلقات المترجمة المضافة حديثاً للمسلسلات التركية',
  },
  series: {
    title: 'جميع المسلسلات',
    description: 'قائمة المسلسلات التركية المستمرة والموسمية كاملة',
  },
  movies: {
    title: 'الأفلام المترجمة',
    description: 'الأفلام التركية والسينمائية المترجمة بجودة عالية',
  },
  archive: {
    title: 'المسلسلات الكاملة',
    description: 'أرشيف المسلسلات التركية المنتهية والمكتملة جميع حلقاتها',
  },
};

function sanitizeOrigin(req: Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
    try {
      const u = new URL(configuredAppUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return `${u.protocol}//${u.host}`;
      }
    } catch {
      // Fallback to validated request headers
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

function sha256Digest(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function safeEqualSecret(provided: string, expected: string): boolean {
  return crypto.timingSafeEqual(sha256Digest(provided), sha256Digest(expected));
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const RATE_LIMIT_MAX = 120;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const rateBuckets = new Map<string, RateBucket>();

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateBuckets.delete(key);
    }
  }
}, 2 * 60 * 1000).unref();

function rateLimitMiddleware(req: Request, res: Response, next: NextFunction) {
  const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  let bucket = rateBuckets.get(clientIp);
  if (!bucket || bucket.resetAt <= now) {
    bucket = {count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS};
    rateBuckets.set(clientIp, bucket);
  }
  bucket.count += 1;

  const remaining = Math.max(0, RATE_LIMIT_MAX - bucket.count);
  const resetSeconds = Math.ceil((bucket.resetAt - now) / 1000);
  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  res.setHeader('X-RateLimit-Reset', String(resetSeconds));

  if (bucket.count > RATE_LIMIT_MAX) {
    res.setHeader('Retry-After', String(resetSeconds));
    return res.status(429).json({
      ok: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'تم تجاوز الحد المسموح للطلبات، يرجى المحاولة بعد قليل.',
      },
    });
  }
  next();
}

function makeAbsUrl(origin: string, maybeRelative?: string): string | null {
  if (!maybeRelative) return null;
  if (maybeRelative.startsWith('http://') || maybeRelative.startsWith('https://')) {
    return maybeRelative;
  }
  if (maybeRelative.startsWith('/')) {
    return `${origin}${maybeRelative}`;
  }
  return `${origin}/${maybeRelative}`;
}

function formatMediaItem(item: MediaItem, origin: string) {
  const detailUrl =
    item.type === 'series'
      ? `${origin}/api/v1/series/${item.id}`
      : `${origin}/api/v1/watch/${item.id}`;
  const streamUrl =
    item.type === 'series' ? null : `${origin}/api/v1/stream/${item.id}`;

  return {
    id: item.id,
    title: item.title,
    type: item.type,
    poster: item.poster || null,
    widePoster: item.widePoster || null,
    episodeNumber: item.episodeNumber || null,
    badge: item.badge || null,
    pickReason: item.pickReason || null,
    sourceUrl: item.url,
    endpoints: {
      detail: detailUrl,
      stream: streamUrl,
    },
  };
}

function formatStream(stream: ResolvedStream, origin: string) {
  const absUrl = makeAbsUrl(origin, stream.url);
  const absProxy = makeAbsUrl(origin, stream.proxyUrl);
  const playbackUrl =
    stream.mode === 'hls'
      ? (stream.preferProxy && absProxy ? absProxy : absUrl) || absProxy
      : absUrl;

  return {
    server: stream.name,
    mode: stream.mode,
    quality: stream.quality || (stream.mode === 'hls' ? 'Multi-HD HLS' : stream.mode === 'mp4' ? 'HD MP4' : 'Embed'),
    playbackUrl,
    directUrl: stream.mode === 'hls' || stream.mode === 'iframe' ? absUrl : null,
    proxyUrl: absProxy || (stream.mode === 'mp4' ? absUrl : null),
    embedUrl: stream.embedUrl || null,
    preferProxy: Boolean(stream.preferProxy),
  };
}

function buildOpenApiSpec(origin: string, requiresApiKey: boolean) {
  const securityScheme = requiresApiKey
    ? {
        ApiKeyHeader: {
          type: 'apiKey',
          in: 'header',
          name: 'X-API-Key',
          description: 'مفتاح الـ API المهيأ في متغير البيئة EILIN_API_KEY',
        },
      }
    : undefined;

  return {
    openapi: '3.1.0',
    info: {
      title: 'Eilin Content API (ايلين)',
      version: '1.0.0',
      description:
        'واجهة برمجة تطبيقات رسمية متكاملة لربط تطبيقات الهواتف والأجهزة اللوحية و Android TV بمحتوى منصة ايلين للمسلسلات والأفلام التركية.',
    },
    servers: [{url: `${origin}/api/v1`, description: 'Live Eilin API v1 Server'}],
    ...(securityScheme ? {components: {securitySchemes: securityScheme}, security: [{ApiKeyHeader: []}]} : {}),
    paths: {
      '/home': {
        get: {
          summary: 'الصفحة الرئيسية الكاملة',
          description: 'جلب المختارات اليومية، أحدث الحلقات، الأفلام، جميع المسلسلات، والأرشيف.',
          parameters: [
            {name: 'refresh', in: 'query', schema: {type: 'string', enum: ['0', '1']}},
          ],
          responses: {'200': {description: 'Home catalog payload'}},
        },
      },
      '/featured': {
        get: {
          summary: 'المختارات اليومية',
          description: 'قائمة الأعمال المختارة لليوم مع البوسترات العريضة.',
          responses: {'200': {description: 'Daily featured spotlight'}},
        },
      },
      '/categories': {
        get: {
          summary: 'الأقسام المتاحة',
          description: 'يعيد قائمة الأقسام المدعومة وروابطها وعدد العناصر الأولية.',
          responses: {'200': {description: 'Categories directory'}},
        },
      },
      '/catalog/{category}': {
        get: {
          summary: 'تصفح أي قسم مع ترقيم الصفحات',
          parameters: [
            {
              name: 'category',
              in: 'path',
              required: true,
              schema: {type: 'string', enum: ['latest', 'series', 'movies', 'archive']},
            },
            {name: 'page', in: 'query', schema: {type: 'integer', minimum: 1, maximum: 50, default: 1}},
          ],
          responses: {'200': {description: 'Paginated catalog list'}},
        },
      },
      '/series/{id}': {
        get: {
          summary: 'تفاصيل المسلسل وجميع الحلقات مرتبة تصاعدياً',
          parameters: [{name: 'id', in: 'path', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Series details + ascending episode list (1 -> N)'}},
        },
      },
      '/watch/{id}': {
        get: {
          summary: 'تفاصيل الحلقة أو الفيلم + التنقل بين الحلقات',
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {
              name: 'includeStreams',
              in: 'query',
              schema: {type: 'string', enum: ['0', '1']},
              description: 'عند التمرير بـ 1 يتم إرجاع روابط البث المباشر في نفس الطلب',
            },
          ],
          responses: {'200': {description: 'Episode or movie details and navigation'}},
        },
      },
      '/stream/{id}': {
        get: {
          summary: 'روابط البث الموحدة الجاهزة للتشغيل (HLS / MP4)',
          parameters: [
            {name: 'id', in: 'path', required: true, schema: {type: 'string'}},
            {name: 'refresh', in: 'query', schema: {type: 'string', enum: ['0', '1']}},
          ],
          responses: {'200': {description: 'Unified ordered stream queue with playbackUrl'}},
        },
      },
      '/search': {
        get: {
          summary: 'البحث الشامل في المسلسلات والأفلام',
          parameters: [{name: 'q', in: 'query', required: true, schema: {type: 'string'}}],
          responses: {'200': {description: 'Search results'}},
        },
      },
      '/sync': {
        get: {
          summary: 'مزامنة سريعة للتطبيق',
          description: 'نقطة مدمجة لمزامنة كل أقسام الصفحة الرئيسية مع دعم ETag.',
          responses: {'200': {description: 'Compact sync snapshot'}},
        },
      },
    },
  };
}

export function createApiV1Router(deps: ApiV1Deps): Router {
  const router = express.Router();

  const configuredApiKey = () => (process.env.EILIN_API_KEY || '').trim();

  // CORS handling: open read-only CORS when public; origin-restricted when EILIN_API_KEY is active
  router.use((req, res, next) => {
    const keyRequired = configuredApiKey().length > 0;
    const reqOrigin = req.get('origin');
    const hostOrigin = sanitizeOrigin(req);

    if (!keyRequired) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (reqOrigin && reqOrigin === hostOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Range, X-API-Key, Authorization');
    res.setHeader('Access-Control-Expose-Headers', 'X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, ETag');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(405).json({
        ok: false,
        error: {code: 'METHOD_NOT_ALLOWED', message: 'واجهة المحتوى للقراءة فقط (GET).'},
      });
    }
    next();
  });

  router.use(rateLimitMiddleware);

  // Public health check
  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      data: {
        service: 'eilin-content-api',
        version: '1.0',
        status: 'healthy',
        authRequired: configuredApiKey().length > 0,
      },
      meta: {timestamp: Date.now()},
    });
  });

  // Public API manifest & OpenAPI 3.1 schema
  router.get('/', (req, res) => {
    const origin = sanitizeOrigin(req);
    const requiresApiKey = configuredApiKey().length > 0;
    res.json({
      ok: true,
      data: {
        name: 'Eilin Content API',
        version: '1.0.0',
        baseUrl: `${origin}/api/v1`,
        authRequired: requiresApiKey,
        authHeader: requiresApiKey ? 'X-API-Key' : null,
        openapiUrl: `${origin}/api/v1/openapi.json`,
        endpoints: {
          home: `${origin}/api/v1/home`,
          featured: `${origin}/api/v1/featured`,
          categories: `${origin}/api/v1/categories`,
          catalog: `${origin}/api/v1/catalog/{category}?page=1`,
          episodes: `${origin}/api/v1/episodes?page=1`,
          seriesList: `${origin}/api/v1/series?page=1`,
          moviesList: `${origin}/api/v1/movies?page=1`,
          archiveList: `${origin}/api/v1/archive?page=1`,
          seriesDetail: `${origin}/api/v1/series/{id}`,
          watchDetail: `${origin}/api/v1/watch/{id}?includeStreams=1`,
          stream: `${origin}/api/v1/stream/{id}`,
          search: `${origin}/api/v1/search?q={query}`,
          sync: `${origin}/api/v1/sync`,
        },
      },
      meta: {timestamp: Date.now()},
    });
  });

  router.get('/openapi.json', (req, res) => {
    const origin = sanitizeOrigin(req);
    res.json(buildOpenApiSpec(origin, configuredApiKey().length > 0));
  });

  // Optional API Key guard when EILIN_API_KEY env var is configured
  router.use((req, res, next) => {
    const expectedKey = configuredApiKey();
    if (!expectedKey) return next();

    const headerKey = typeof req.get('x-api-key') === 'string' ? req.get('x-api-key')!.trim() : '';
    const authHeader = typeof req.get('authorization') === 'string' ? req.get('authorization')!.trim() : '';
    const bearerKey = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const queryKey = typeof req.query.api_key === 'string' ? req.query.api_key.trim() : '';
    const provided = headerKey || bearerKey || queryKey;

    if (!provided || !safeEqualSecret(provided, expectedKey)) {
      return res.status(401).json({
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'مفتاح API غير صالح أو مفقود. أرسله عبر X-API-Key.',
        },
      });
    }
    next();
  });

  function resolveTargetUrl(req: Request, pathId?: string): string | null {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (rawUrl) {
      return deps.isAllowedQesehUrl(rawUrl) ? rawUrl : null;
    }
    const rawId = (pathId || (typeof req.query.id === 'string' ? req.query.id : '')).trim();
    if (!rawId || rawId.length > 2048) return null;
    try {
      const decoded = Buffer.from(rawId, 'base64url').toString('utf8').trim();
      return deps.isAllowedQesehUrl(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  // 1. Full home catalog
  router.get('/home', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const refresh = req.query.refresh === '1';
      const catalog = await deps.loadHomeCatalog(refresh);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        ok: true,
        data: {
          dailyDate: catalog.dailyDate || null,
          featured: catalog.featured.map((i) => formatMediaItem(i, origin)),
          latestEpisodes: catalog.latestEpisodes.map((i) => formatMediaItem(i, origin)),
          movies: catalog.movies.map((i) => formatMediaItem(i, origin)),
          allSeries: catalog.allSeries.map((i) => formatMediaItem(i, origin)),
          completedSeries: catalog.completedSeries.map((i) => formatMediaItem(i, origin)),
        },
        meta: {
          version: '1.0',
          fetchedAt: catalog.fetchedAt,
          counts: {
            featured: catalog.featured.length,
            latestEpisodes: catalog.latestEpisodes.length,
            movies: catalog.movies.length,
            allSeries: catalog.allSeries.length,
            completedSeries: catalog.completedSeries.length,
          },
        },
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب المحتوى الرئيسي حالياً'},
      });
    }
  });

  // 2. Daily featured picks
  router.get('/featured', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const catalog = await deps.loadHomeCatalog(false);
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.json({
        ok: true,
        data: {
          dailyDate: catalog.dailyDate || null,
          items: catalog.featured.map((i) => formatMediaItem(i, origin)),
        },
        meta: {count: catalog.featured.length, fetchedAt: catalog.fetchedAt},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب المختارات اليومية'},
      });
    }
  });

  // 3. Categories directory
  router.get('/categories', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const catalog = await deps.loadHomeCatalog(false);
      const list = (Object.keys(CATEGORY_INFO) as CatalogCategory[]).map((slug) => {
        const previewItems =
          slug === 'latest'
            ? catalog.latestEpisodes
            : slug === 'series'
              ? catalog.allSeries
              : slug === 'movies'
                ? catalog.movies
                : catalog.completedSeries;
        return {
          slug,
          title: CATEGORY_INFO[slug].title,
          description: CATEGORY_INFO[slug].description,
          previewCount: previewItems.length,
          coverPoster: previewItems.find((i) => i.poster)?.poster || null,
          endpoint: `${origin}/api/v1/catalog/${slug}?page=1`,
        };
      });
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: list,
        meta: {count: list.length},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب الأقسام'},
      });
    }
  });

  async function handleCatalogRequest(req: Request, res: Response, categoryParam?: string) {
    const rawCategory = String(categoryParam || req.query.category || 'latest').trim() as CatalogCategory;
    if (!VALID_CATEGORIES.has(rawCategory)) {
      return res.status(400).json({
        ok: false,
        error: {
          code: 'INVALID_CATEGORY',
          message: 'القسم غير صالح. الأقسام المتاحة: latest, series, movies, archive.',
        },
      });
    }
    const page = Math.max(1, Math.min(50, parseInt(String(req.query.page || '1'), 10) || 1));
    try {
      const origin = sanitizeOrigin(req);
      const items = await deps.loadCatalogPage(rawCategory, page);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: {
          category: rawCategory,
          title: CATEGORY_INFO[rawCategory].title,
          items: items.map((i) => formatMediaItem(i, origin)),
        },
        meta: {
          pagination: {
            page,
            count: items.length,
            hasPrev: page > 1,
            prevPage: page > 1 ? page - 1 : null,
            hasNext: items.length >= 12 && page < 50,
            nextPage: items.length >= 12 && page < 50 ? page + 1 : null,
          },
        },
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر تحميل عناصر القسم المطلوب'},
      });
    }
  }

  // 4. Paginated catalog routes + clean shortcut aliases
  router.get('/catalog', (req, res) => handleCatalogRequest(req, res));
  router.get('/catalog/:category', (req, res) => handleCatalogRequest(req, res, String(req.params.category)));
  router.get('/episodes', (req, res) => handleCatalogRequest(req, res, 'latest'));
  router.get('/movies', (req, res) => handleCatalogRequest(req, res, 'movies'));
  router.get('/archive', (req, res) => handleCatalogRequest(req, res, 'archive'));

  // `/series` can either list paginated series OR inspect `/series/detail?id=...`
  router.get('/series', (req, res) => {
    if (req.query.id || req.query.url) {
      return handleSeriesDetail(req, res);
    }
    return handleCatalogRequest(req, res, 'series');
  });

  async function handleSeriesDetail(req: Request, res: Response, pathId?: string) {
    const targetUrl = resolveTargetUrl(req, pathId);
    if (!targetUrl) {
      return res.status(400).json({
        ok: false,
        error: {code: 'INVALID_ID_OR_URL', message: 'معرّف المسلسل أو الرابط غير صالح'},
      });
    }
    try {
      const origin = sanitizeOrigin(req);
      const detail = await deps.loadSeriesDetail(targetUrl);
      const formattedEpisodes = detail.episodes.map((ep) => formatMediaItem(ep, origin));
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          sourceUrl: detail.url,
          cover: detail.cover || null,
          story: detail.story || '',
          cast: detail.cast,
          episodesCount: formattedEpisodes.length,
          firstEpisode: formattedEpisodes[0] || null,
          latestEpisode: formattedEpisodes[formattedEpisodes.length - 1] || null,
          episodes: formattedEpisodes,
        },
        meta: {order: 'ascending', version: '1.0'},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب تفاصيل المسلسل والحلقات'},
      });
    }
  }

  router.get('/series/detail', (req, res) => handleSeriesDetail(req, res));
  router.get('/series/:id', (req, res) => handleSeriesDetail(req, res, String(req.params.id)));

  // 5. Watch detail (episode or movie) + optional embedded streams
  async function handleWatchDetail(req: Request, res: Response, pathId?: string) {
    const targetUrl = resolveTargetUrl(req, pathId);
    if (!targetUrl) {
      return res.status(400).json({
        ok: false,
        error: {code: 'INVALID_ID_OR_URL', message: 'معرّف الحلقة أو الفيلم غير صالح'},
      });
    }
    const includeStreams = req.query.includeStreams === '1' || req.query.streams === '1';
    const refresh = req.query.refresh === '1';

    try {
      const origin = sanitizeOrigin(req);
      const detail = await deps.loadWatchDetail(targetUrl, refresh);
      const resolvedStreams = includeStreams
        ? (await deps.resolveUnifiedStreams(targetUrl, refresh)).map((s) => formatStream(s, origin))
        : null;

      res.setHeader('Cache-Control', includeStreams ? 'private, max-age=45' : 'public, max-age=90');
      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          type: detail.type,
          sourceUrl: detail.url,
          poster: detail.poster || null,
          story: detail.story || '',
          cast: detail.cast,
          series: detail.seriesUrl
            ? {
                id: Buffer.from(detail.seriesUrl).toString('base64url'),
                title: detail.seriesTitle || null,
                sourceUrl: detail.seriesUrl,
                endpoint: `${origin}/api/v1/series/${Buffer.from(detail.seriesUrl).toString('base64url')}`,
              }
            : null,
          episodeNumber: detail.episodeNumber || null,
          prevEpisode: detail.prevEpisode ? formatMediaItem(detail.prevEpisode, origin) : null,
          nextEpisode: detail.nextEpisode ? formatMediaItem(detail.nextEpisode, origin) : null,
          episodes: detail.episodes.map((ep) => formatMediaItem(ep, origin)),
          streamEndpoint: `${origin}/api/v1/stream/${Buffer.from(detail.url).toString('base64url')}`,
          ...(resolvedStreams
            ? {
                stream: {
                  primary: resolvedStreams[0] || null,
                  streams: resolvedStreams,
                },
              }
            : {}),
        },
        meta: {version: '1.0', includesStreams: includeStreams},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر جلب بيانات المشاهدة'},
      });
    }
  }

  router.get('/watch', (req, res) => handleWatchDetail(req, res));
  router.get('/watch/:id', (req, res) => handleWatchDetail(req, res, String(req.params.id)));

  // 6. Dedicated unified stream resolver for native app players
  async function handleStreamResolve(req: Request, res: Response, pathId?: string) {
    const targetUrl = resolveTargetUrl(req, pathId);
    if (!targetUrl) {
      return res.status(400).json({
        ok: false,
        error: {code: 'INVALID_ID_OR_URL', message: 'معرّف الحلقة أو الفيلم غير صالح'},
      });
    }
    const refresh = req.query.refresh === '1';

    try {
      const origin = sanitizeOrigin(req);
      const rawStreams = await deps.resolveUnifiedStreams(targetUrl, refresh);
      const formatted = rawStreams.map((s) => formatStream(s, origin));
      const primary = formatted.find((s) => s.mode === 'hls' || s.mode === 'mp4') || formatted[0] || null;

      res.setHeader('Cache-Control', 'private, max-age=45');
      res.json({
        ok: true,
        data: {
          id: Buffer.from(targetUrl).toString('base64url'),
          primary,
          streams: formatted,
        },
        meta: {count: formatted.length, version: '1.0'},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'STREAM_UNAVAILABLE', message: 'تعذر استخراج روابط البث حالياً'},
      });
    }
  }

  router.get('/stream', (req, res) => handleStreamResolve(req, res));
  router.get('/stream/:id', (req, res) => handleStreamResolve(req, res, String(req.params.id)));

  // 7. Full search across library
  router.get('/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (!q) {
      return res.status(400).json({
        ok: false,
        error: {code: 'MISSING_QUERY', message: 'يرجى تمرير كلمة البحث في المعامل q'},
      });
    }
    try {
      const origin = sanitizeOrigin(req);
      const items = await deps.searchCatalog(q);
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({
        ok: true,
        data: {
          query: q,
          items: items.map((i) => formatMediaItem(i, origin)),
        },
        meta: {count: items.length},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر إتمام البحث حالياً'},
      });
    }
  });

  // 8. Sync snapshot endpoint for mobile offline/home cache refresh
  router.get('/sync', async (req, res) => {
    try {
      const origin = sanitizeOrigin(req);
      const catalog = await deps.loadHomeCatalog(false);
      const payload = {
        dailyDate: catalog.dailyDate || null,
        fetchedAt: catalog.fetchedAt,
        featured: catalog.featured.map((i) => formatMediaItem(i, origin)),
        latestEpisodes: catalog.latestEpisodes.map((i) => formatMediaItem(i, origin)),
        movies: catalog.movies.map((i) => formatMediaItem(i, origin)),
        allSeries: catalog.allSeries.map((i) => formatMediaItem(i, origin)),
        completedSeries: catalog.completedSeries.map((i) => formatMediaItem(i, origin)),
      };
      const etag = `"eilin-${crypto.createHash('sha1').update(`${catalog.dailyDate}:${catalog.fetchedAt}:${catalog.latestEpisodes[0]?.id || ''}`).digest('hex').slice(0, 16)}"`;
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=60');
      if (req.get('if-none-match') === etag) {
        return res.status(304).end();
      }
      res.json({
        ok: true,
        data: payload,
        meta: {version: '1.0', etag},
      });
    } catch {
      res.status(502).json({
        ok: false,
        error: {code: 'UPSTREAM_ERROR', message: 'تعذر تنفيذ المزامنة حالياً'},
      });
    }
  });

  return router;
}
