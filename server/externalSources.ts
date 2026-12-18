import * as cheerio from 'cheerio';
import type {
  CustomSectionCatalog,
  ExternalSourceConfig,
  ExternalSourceSection,
  MediaItem,
  MediaType,
  SeriesDetail,
} from '../src/types.ts';
import {
  getExternalSources,
  isSafeHttpUrl,
  updateExternalSourceSyncStats,
} from './adminStore.ts';

const FETCH_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function normalizeArabicTurkishTitle(rawTitle: string): string {
  return rawTitle
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Strip Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\b(مسلسل|فيلم|انمي|برنامج|مشاهدة|مشاهده|تحميل|اون لاين|اونلاين|مترجم|مترجمه|مدبلج|مدبلجه|كامل|كامله|حصريا|جديد)\b/gi, ' ')
    .replace(/\b(hd|fhd|uhd|4k|8k|1080p|720p|480p|web-dl|bluray|turkish|arabic)\b/gi, ' ')
    .replace(/(?:الحلقه|الحلقة|حلقه|حلقة|episode|ep)\s*\d+/gi, ' ')
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractEpisodeNumFromText(text: string): string | undefined {
  const m = text.match(/(?:الحلقة|الحلقه|حلقة|حلقه|episode|ep\.?)\s*(\d{1,4})/i);
  if (m) return m[1];
  const trailing = text.match(/\s(\d{1,3})$/);
  return trailing ? trailing[1] : undefined;
}

export function buildMediaDedupeKeys(item: Pick<MediaItem, 'title' | 'type' | 'url' | 'episodeNumber'>): string[] {
  const keys: string[] = [];
  if (item.url) {
    keys.push(`url:${item.url.replace(/\/+$/, '').toLowerCase()}`);
    try {
      const u = new URL(item.url);
      const slug = u.pathname.replace(/\/+$/, '').split('/').pop()?.toLowerCase();
      if (slug && slug.length > 3) {
        keys.push(`slug:${item.type}:${slug}`);
      }
    } catch {
      // Ignore non-URL schemes
    }
  }

  const norm = normalizeArabicTurkishTitle(item.title || '');
  if (norm.length >= 2) {
    const epNum = item.episodeNumber || extractEpisodeNumFromText(item.title || '');
    if (item.type === 'episode' && epNum) {
      keys.push(`ep:${norm}#${epNum}`);
    } else {
      keys.push(`title:${item.type}:${norm}`);
      // Also add type-agnostic title key for series vs movie overlap avoidance
      if (item.type !== 'episode') {
        keys.push(`work:${norm}`);
      }
    }
  }
  return keys;
}

export class CatalogDeduplicator {
  private seenKeys = new Set<string>();

  constructor(seedItems: MediaItem[] = []) {
    for (const item of seedItems) {
      this.register(item);
    }
  }

  hasDuplicate(item: MediaItem): boolean {
    const keys = buildMediaDedupeKeys(item);
    return keys.some((k) => this.seenKeys.has(k));
  }

  register(item: MediaItem) {
    const keys = buildMediaDedupeKeys(item);
    for (const k of keys) {
      this.seenKeys.add(k);
    }
  }

  filterUnique(items: MediaItem[]): {unique: MediaItem[]; skippedCount: number} {
    const unique: MediaItem[] = [];
    let skippedCount = 0;
    for (const item of items) {
      if (this.hasDuplicate(item)) {
        skippedCount += 1;
        continue;
      }
      this.register(item);
      unique.push(item);
    }
    return {unique, skippedCount};
  }
}

async function fetchExternalHtml(targetUrl: string): Promise<string> {
  if (!isSafeHttpUrl(targetUrl)) {
    throw new Error('رابط غير مسموح أو محجوب أمنياً');
  }
  const u = new URL(targetUrl);
  const res = await fetch(targetUrl, {
    headers: {
      'User-Agent': FETCH_UA,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
      Referer: `${u.origin}/`,
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return await res.text();
}

function toAbsoluteUrl(raw: string | undefined, base: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('javascript:')) return '';
  try {
    const resolved = new URL(trimmed, base).toString();
    return isSafeHttpUrl(resolved) ? resolved : '';
  } catch {
    return '';
  }
}

function extractBackgroundImageUrl(styleAttr?: string): string {
  if (!styleAttr) return '';
  const m = styleAttr.match(/url\(['"]?([^'")]+)['"]?\)/i);
  return m ? m[1] : '';
}

function inferTypeFromContext(title: string, url: string, fallback: MediaType): MediaType {
  const combined = `${title} ${url}`.toLowerCase();
  if (/فيلم|افلام|movie|film|filmler/i.test(combined)) return 'movie';
  if (/حلقة|الحلقة|حلقه|episode|watch|مشاهدة/i.test(combined) && /\d+/.test(combined)) {
    return 'episode';
  }
  if (/مسلسل|مسلسلات|series|dizi|diziler/i.test(combined)) return 'series';
  return fallback;
}

export function parseMediaCardsFromHtml(
  html: string,
  pageUrl: string,
  sourceId: string,
  sourceName: string,
  fallbackType: MediaType = 'series',
): MediaItem[] {
  const $ = cheerio.load(html);
  const items: MediaItem[] = [];
  const seenUrls = new Set<string>();
  const origin = new URL(pageUrl).origin;

  const candidateSelectors = [
    'article',
    '.MovieItem',
    '.Block--Item',
    '.BlockItem',
    '.GridItem',
    '.post',
    '.item',
    '.film-item',
    '.series-item',
    '.card',
    '.box-item',
    '.col-6 a[href]',
    '.grid a[href]',
  ];

  const extractCard = (el: cheerio.Cheerio<any>) => {
    const anchor = el.is('a') ? el : el.find('a[href]').first();
    const rawHref = anchor.attr('href') || '';
    const url = toAbsoluteUrl(rawHref, pageUrl);
    if (!url || !url.startsWith(origin)) return;
    if (
      url === pageUrl ||
      url === origin ||
      url === `${origin}/` ||
      /\/(login|register|wp-admin|wp-login|contact|privacy|terms|page\/\d+\/?$)/i.test(url)
    ) {
      return;
    }
    if (seenUrls.has(url)) return;

    const img = el.find('img').first();
    const rawPoster =
      img.attr('data-src') ||
      img.attr('data-lazy-src') ||
      img.attr('data-original') ||
      img.attr('src') ||
      extractBackgroundImageUrl(el.attr('style') || el.find('[style*="background"]').first().attr('style'));
    const poster = toAbsoluteUrl(rawPoster, pageUrl);

    const rawTitle =
      el.find('h1, h2, h3, h4, .title, .Title, .movie-title, .entry-title').first().text().trim() ||
      anchor.attr('title')?.trim() ||
      img.attr('alt')?.trim() ||
      anchor.text().trim();

    const title = rawTitle.replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3 || title.length > 220) return;
    if (/^(الرئيسية|تسجيل|دخول|بحث|المزيد|التالي|السابق|contact|home)$/i.test(title)) return;
    if (!poster) return;

    seenUrls.add(url);
    const type = inferTypeFromContext(title, url, fallbackType);
    const episodeNumber = type === 'episode' ? extractEpisodeNumFromText(title) : undefined;

    items.push({
      id: Buffer.from(url).toString('base64url'),
      title,
      url,
      poster,
      type,
      ...(episodeNumber ? {episodeNumber} : {}),
      badge: sourceName,
      sourceId,
      sourceName,
    });
  };

  for (const selector of candidateSelectors) {
    $(selector).each((_, node) => {
      if (items.length >= 60) return false;
      extractCard($(node));
    });
    if (items.length >= 24) break;
  }

  return items;
}

function guessSectionTargetType(
  title: string,
  url: string,
): ExternalSourceSection['targetType'] {
  const combined = `${title} ${url}`.toLowerCase();
  if (/فيلم|أفلام|افلام|movie|film/i.test(combined)) return 'movies';
  if (/حلقات|جديد|احدث|أحدث|latest|episode/i.test(combined)) return 'latest';
  if (/مسلسلات|مسلسل|series|dizi/i.test(combined)) return 'series';
  return 'section';
}

export async function inspectExternalSource(rawBaseUrl: string): Promise<{
  name: string;
  baseUrl: string;
  sections: ExternalSourceSection[];
  previewItems: MediaItem[];
}> {
  if (!isSafeHttpUrl(rawBaseUrl)) {
    throw new Error('الرابط غير صالح أو غير مسموح');
  }
  const parsed = new URL(rawBaseUrl);
  const origin = parsed.origin;
  const html = await fetchExternalHtml(origin);
  const $ = cheerio.load(html);

  const siteTitle =
    $('meta[property="og:site_name"]').attr('content')?.trim() ||
    $('title').first().text().split(/[|\-–]/)[0]?.trim() ||
    parsed.hostname;

  const discoveredSections: ExternalSourceSection[] = [];
  const seenSecUrls = new Set<string>();

  $('nav a[href], header a[href], .menu a[href], .categories a[href], .navbar a[href]').each(
    (_, node) => {
      if (discoveredSections.length >= 16) return false;
      const a = $(node);
      const href = toAbsoluteUrl(a.attr('href'), origin);
      const title = a.text().replace(/\s+/g, ' ').trim();
      if (!href || !href.startsWith(origin) || seenSecUrls.has(href)) return;
      if (href === origin || href === `${origin}/`) return;
      if (!title || title.length < 2 || title.length > 60) return;
      if (/تسجيل|دخول|تواصل|سياسة|اتصل|login|contact|privacy/i.test(title)) return;

      seenSecUrls.add(href);
      discoveredSections.push({
        id: `sec_${discoveredSections.length + 1}_${Buffer.from(href).toString('base64url').slice(0, 8)}`,
        title,
        url: href,
        targetType: guessSectionTargetType(title, href),
        enabled: true,
      });
    },
  );

  // Always offer the source homepage as a section fallback if few nav sections found
  if (discoveredSections.length === 0) {
    discoveredSections.push({
      id: 'sec_home',
      title: `مختارات ${siteTitle}`,
      url: origin,
      targetType: 'section',
      enabled: true,
    });
  }

  const previewItems = parseMediaCardsFromHtml(html, origin, 'preview', siteTitle, 'series').slice(
    0,
    18,
  );

  return {
    name: siteTitle,
    baseUrl: origin,
    sections: discoveredSections,
    previewItems,
  };
}

export async function collectExternalSourcesCatalog(dedupe: CatalogDeduplicator): Promise<{
  latestEpisodes: MediaItem[];
  movies: MediaItem[];
  allSeries: MediaItem[];
  customSections: CustomSectionCatalog[];
}> {
  const sources = getExternalSources().filter((s) => s.enabled);
  const latestEpisodes: MediaItem[] = [];
  const movies: MediaItem[] = [];
  const allSeries: MediaItem[] = [];
  const customSections: CustomSectionCatalog[] = [];

  if (sources.length === 0) {
    return {latestEpisodes, movies, allSeries, customSections};
  }

  await Promise.all(
    sources.map(async (src: ExternalSourceConfig) => {
      const enabledSections = src.sections.filter((s) => s.enabled);
      let totalImported = 0;
      let totalSkipped = 0;

      for (const sec of enabledSections.slice(0, 6)) {
        try {
          const html = await fetchExternalHtml(sec.url);
          const fallbackType: MediaType =
            sec.targetType === 'movies'
              ? 'movie'
              : sec.targetType === 'latest'
                ? 'episode'
                : 'series';
          const rawItems = parseMediaCardsFromHtml(html, sec.url, src.id, src.name, fallbackType);
          const {unique, skippedCount} = dedupe.filterUnique(rawItems);
          totalImported += unique.length;
          totalSkipped += skippedCount;

          if (unique.length === 0) continue;

          if (sec.targetType === 'movies') {
            movies.push(...unique);
          } else if (sec.targetType === 'latest') {
            latestEpisodes.push(...unique);
          } else if (sec.targetType === 'series') {
            allSeries.push(...unique);
          }

          customSections.push({
            id: `${src.id}_${sec.id}`,
            title: sec.title,
            subtitle: `مستورد تلقائياً من ${src.name} · بدون تكرار`,
            sourceName: src.name,
            items: unique.slice(0, 24),
          });
        } catch {
          // Skip unavailable section silently
        }
      }

      updateExternalSourceSyncStats(src.id, {
        importedCount: totalImported,
        skippedDuplicates: totalSkipped,
      });
    }),
  );

  return {latestEpisodes, movies, allSeries, customSections};
}

export function isRegisteredExternalSourceUrl(rawUrl: string): boolean {
  if (!isSafeHttpUrl(rawUrl)) return false;
  try {
    const targetHost = new URL(rawUrl).hostname.toLowerCase();
    return getExternalSources().some((src) => {
      if (!src.enabled) return false;
      try {
        return new URL(src.baseUrl).hostname.toLowerCase() === targetHost;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

export async function scrapeExternalSeriesDetail(seriesUrl: string): Promise<SeriesDetail> {
  const html = await fetchExternalHtml(seriesUrl);
  const $ = cheerio.load(html);
  const origin = new URL(seriesUrl).origin;

  const title =
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    'مسلسل';
  const cover =
    toAbsoluteUrl($('meta[property="og:image"]').attr('content'), seriesUrl) ||
    toAbsoluteUrl($('.poster img, .cover img, article img').first().attr('src'), seriesUrl);
  const story =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    $('.story, .description, .entry-content p').first().text().trim() ||
    '';

  const episodes: MediaItem[] = [];
  const seen = new Set<string>();
  $('a[href]').each((_, node) => {
    const a = $(node);
    const href = toAbsoluteUrl(a.attr('href'), seriesUrl);
    const text = a.text().replace(/\s+/g, ' ').trim();
    if (!href || !href.startsWith(origin) || seen.has(href) || href === seriesUrl) return;
    if (!/حلقة|حلقه|episode|ep/i.test(`${text} ${href}`)) return;
    seen.add(href);
    const epNum = extractEpisodeNumFromText(`${text} ${href}`);
    episodes.push({
      id: Buffer.from(href).toString('base64url'),
      title: text || `الحلقة ${epNum || episodes.length + 1}`,
      url: href,
      poster: cover,
      type: 'episode',
      ...(epNum ? {episodeNumber: epNum} : {}),
    });
  });

  episodes.sort((a, b) => Number(a.episodeNumber || 0) - Number(b.episodeNumber || 0));

  return {
    title,
    url: seriesUrl,
    cover,
    story,
    cast: [],
    episodes,
  };
}

export async function scrapeExternalWatchEmbeds(watchUrl: string): Promise<{
  title: string;
  poster: string;
  story: string;
  streams: Array<{name: string; label: string; url: string; mode: 'hls' | 'mp4' | 'iframe'}>;
}> {
  const html = await fetchExternalHtml(watchUrl);
  const $ = cheerio.load(html);

  const title =
    $('h1').first().text().trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    'مشاهدة';
  const poster =
    toAbsoluteUrl($('meta[property="og:image"]').attr('content'), watchUrl) ||
    toAbsoluteUrl($('video').attr('poster'), watchUrl);
  const story =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    $('.story, .description, .entry-content p').first().text().trim() ||
    '';

  const streams: Array<{name: string; label: string; url: string; mode: 'hls' | 'mp4' | 'iframe'}> = [];
  const seen = new Set<string>();

  const pushStream = (rawUrl: string, label: string, forcedMode?: 'hls' | 'mp4' | 'iframe') => {
    const clean = toAbsoluteUrl(rawUrl, watchUrl);
    if (!clean || seen.has(clean)) return;
    if (/googlesyndication|doubleclick|adservice|popads|exoclick/i.test(clean)) return;
    seen.add(clean);
    const mode: 'hls' | 'mp4' | 'iframe' =
      forcedMode ||
      (/\.m3u8/i.test(clean) ? 'hls' : /\.mp4/i.test(clean) ? 'mp4' : 'iframe');
    streams.push({
      name: `ext-${streams.length + 1}`,
      label: label || `سيرفر خارجي ${streams.length + 1}`,
      url: clean,
      mode,
    });
  };

  $('video source[src], video[src]').each((_, node) => {
    const src = $(node).attr('src') || '';
    if (src) pushStream(src, 'بث مباشر Direct');
  });

  $('[data-embed], [data-url], [data-src], [data-server]').each((_, node) => {
    const el = $(node);
    const candidate =
      el.attr('data-embed') || el.attr('data-url') || el.attr('data-src') || el.attr('data-server') || '';
    if (candidate.startsWith('http')) {
      pushStream(candidate, el.text().trim() || `سيرفر ${streams.length + 1}`);
    }
  });

  $('iframe[src], iframe[data-src]').each((_, node) => {
    const src = $(node).attr('src') || $(node).attr('data-src') || '';
    if (src) pushStream(src, `مشغل ${streams.length + 1}`, 'iframe');
  });

  // Regex fallback for raw m3u8/mp4 URLs inside inline player configs
  const m3u8Matches = html.match(/https?:\/\/[^"'\s<>]+\.m3u8(?:\?[^"'\s<>]*)?/gi) || [];
  for (const m of m3u8Matches.slice(0, 4)) {
    pushStream(m, 'بث مباشر HLS', 'hls');
  }
  const mp4Matches = html.match(/https?:\/\/[^"'\s<>]+\.mp4(?:\?[^"'\s<>]*)?/gi) || [];
  for (const m of mp4Matches.slice(0, 3)) {
    pushStream(m, 'بث مباشر MP4', 'mp4');
  }

  return {title, poster, story, streams};
}
