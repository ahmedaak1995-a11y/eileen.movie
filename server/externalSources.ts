import * as cheerio from 'cheerio';
import type {
  CustomSectionCatalog,
  ExternalSourceConfig,
  ExternalSourceSection,
  MediaItem,
  MediaType,
  SeriesDetail,
} from '../src/types.ts';
import {groupEpisodesBySeason} from './seasonHelper.ts';
import {
  getExternalSources,
  isSafeHttpUrl,
  updateExternalSourceSyncStats,
} from './adminStore.ts';

const FETCH_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function toWesternDigits(input: string): string {
  return input
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizeArabicTurkishTitle(rawTitle: string): string {
  return toWesternDigits(rawTitle)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // Strip diacritics & tatweel
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ğ]/g, 'g')
    .replace(/[ş]/g, 's')
    .replace(/[ı]/g, 'i')
    .replace(/[ö]/g, 'o')
    .replace(/[ü]/g, 'u')
    .replace(/[ç]/g, 'c')
    .replace(
      /(?:الموسم|موسم|الجزء|جزء|season|part)\s*(?:الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|\d+)/gi,
      ' ',
    )
    .replace(/\bs\d{1,2}\s*e?\d{0,3}\b/gi, ' ')
    .replace(
      /\b(مسلسل|فيلم|فلم|انمي|برنامج|مشاهدة|مشاهده|شاهد|تحميل|اون لاين|اونلاين|مترجم|مترجمه|مترجمة|مدبلج|مدبلجه|مدبلجة|كامل|كامله|كاملة|حصريا|حصري|جديد|التركي|التركية|التركيه|بجودة|عالية|عاليه|قصه|قصة|عشق|العشق|فيديو|يوتيوب|الاخيرة|الأخيرة|الاخير|الأخير)\b/gi,
      ' ',
    )
    .replace(
      /\b(hd|fhd|uhd|4k|8k|1080p|720p|480p|360p|web-dl|webrip|bluray|turkish|arabic|sub|dub|online|free|watch)\b/gi,
      ' ',
    )
    .replace(/(?:الحلقه|الحلقة|حلقه|حلقة|episode|ep\.?)\s*\d+/gi, ' ')
    .replace(/\(\s*\d{4}\s*\)/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractEpisodeNumFromText(text: string): string | undefined {
  const normalized = toWesternDigits(text);
  const m = normalized.match(/(?:الحلقة|الحلقه|حلقة|حلقه|episode|ep\.?)\s*(\d{1,4})/i);
  if (m) return String(Number(m[1]));
  const slugMatch = normalized.match(/[-_/](?:ep|episode|e)[-_]?(\d{1,4})(?:[-_/]|$)/i);
  if (slugMatch) return String(Number(slugMatch[1]));
  const trailing = normalized.match(/\s(\d{1,3})$/);
  return trailing ? String(Number(trailing[1])) : undefined;
}

function cleanCanonicalUrlForDedupe(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    for (const p of ['utm_source', 'utm_medium', 'utm_campaign', 'ref', 'fbclid']) {
      u.searchParams.delete(p);
    }
    return `${u.origin}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return rawUrl.replace(/\/+$/, '').toLowerCase();
  }
}

export function buildMediaDedupeKeys(
  item: Pick<MediaItem, 'title' | 'type' | 'url' | 'episodeNumber'>,
): string[] {
  const keys: string[] = [];
  if (item.url) {
    keys.push(`url:${cleanCanonicalUrlForDedupe(item.url)}`);
    try {
      const u = new URL(item.url);
      const rawSlug = u.pathname.replace(/\/+$/, '').split('/').pop() || '';
      const decodedSlug = decodeURIComponent(rawSlug).toLowerCase().trim();
      if (decodedSlug && decodedSlug.length > 3 && !/^(index|home|watch|view|post|page)$/i.test(decodedSlug)) {
        keys.push(`slug:${item.type}:${decodedSlug}`);
        if (item.type !== 'episode') {
          keys.push(`workslug:${decodedSlug}`);
        }
        const normSlug = normalizeArabicTurkishTitle(decodedSlug.replace(/[-_]+/g, ' '));
        if (normSlug.length >= 3 && item.type !== 'episode') {
          keys.push(`work:${normSlug}`);
        }
      }
    } catch {
      // Ignore non-URL schemes
    }
  }

  const norm = normalizeArabicTurkishTitle(item.title || '');
  if (norm.length >= 2) {
    const epNum = item.episodeNumber
      ? toWesternDigits(item.episodeNumber).replace(/\D+/g, '')
      : extractEpisodeNumFromText(item.title || '');
    if (item.type === 'episode' && epNum) {
      keys.push(`ep:${norm}#${String(Number(epNum))}`);
    } else {
      keys.push(`title:${item.type}:${norm}`);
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

async function fetchExternalHtml(targetUrl: string, attempts = 2): Promise<string> {
  if (!isSafeHttpUrl(targetUrl)) {
    throw new Error('رابط غير مسموح أو محجوب أمنياً');
  }
  const u = new URL(targetUrl);
  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(targetUrl, {
        redirect: 'follow',
        headers: {
          'User-Agent': FETCH_UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
          'Accept-Language': 'ar,en-US;q=0.9,en;q=0.8',
          'Cache-Control': 'no-cache',
          Referer: `${u.origin}/`,
        },
        signal: AbortSignal.timeout(13000),
      });
      if (res.url && !isSafeHttpUrl(res.url)) {
        throw new Error('تم حجب إعادة توجيه غير آمنة');
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buffer = await res.arrayBuffer();
      const contentType = res.headers.get('content-type') || '';
      const charsetMatch = contentType.match(/charset=([^;\s]+)/i);
      const charset = (charsetMatch?.[1] || 'utf-8').toLowerCase();
      try {
        return new TextDecoder(charset).decode(buffer);
      } catch {
        return new TextDecoder('utf-8').decode(buffer);
      }
    } catch (err) {
      lastErr = err;
      if (attempt < attempts) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
      }
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('تعذر الاتصال بالمصدر الخارجي');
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

function pickFirstFromSrcset(srcset?: string): string {
  if (!srcset) return '';
  const candidates = srcset
    .split(',')
    .map((part) => part.trim().split(/\s+/)[0])
    .filter(Boolean);
  return candidates[candidates.length - 1] || candidates[0] || '';
}

function extractCardPoster(el: cheerio.Cheerio<any>, pageUrl: string): string {
  const img = el.find('img').first();
  const bgNode = el.find('[data-img], [data-bg], [style*="background"]').first();
  const rawPoster =
    el.attr('data-img') ||
    el.attr('data-bg') ||
    bgNode.attr('data-img') ||
    bgNode.attr('data-bg') ||
    img.attr('data-img') ||
    img.attr('data-src') ||
    img.attr('data-lazy-src') ||
    img.attr('data-original') ||
    img.attr('data-echo') ||
    pickFirstFromSrcset(img.attr('data-srcset') || img.attr('srcset')) ||
    img.attr('src') ||
    extractBackgroundImageUrl(el.attr('style') || bgNode.attr('style'));
  return toAbsoluteUrl(rawPoster, pageUrl);
}

function findNextPageUrl(html: string, currentUrl: string, origin: string): string | null {
  const $ = cheerio.load(html);
  const candidate =
    $('link[rel="next"]').attr('href') ||
    $('a[rel="next"]').attr('href') ||
    $('.pagination a.next, .nav-links a.next, .wp-pagenavi a.nextpostslink, a.next.page-numbers').first().attr('href') ||
    '';
  const resolved = toAbsoluteUrl(candidate, currentUrl);
  if (!resolved || !resolved.startsWith(origin) || resolved === currentUrl) return null;
  return resolved;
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
    '.block-post',
    '.posterThumb',
    '.smallPoster',
    '.thumb',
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
      /\/(login|register|wp-admin|wp-login|contact|privacy|terms|tag|author|category\/?$)/i.test(url) ||
      /\/page\/\d+\/?$/i.test(url)
    ) {
      return;
    }
    if (seenUrls.has(url)) return;

    const poster = extractCardPoster(el, pageUrl);
    if (!poster) return;

    const img = el.find('img').first();
    const rawTitle =
      el.find('.title, .Title, .movie-title, .entry-title, .post-title, h1, h2, h3, h4').first().text().trim() ||
      anchor.attr('title')?.trim() ||
      el.attr('title')?.trim() ||
      img.attr('alt')?.trim() ||
      anchor.text().trim();

    const title = rawTitle.replace(/\s+/g, ' ').trim();
    if (!title || title.length < 3 || title.length > 220) return;
    if (/^(الرئيسية|تسجيل|دخول|بحث|المزيد|التالي|السابق|contact|home)$/i.test(title)) return;

    seenUrls.add(url);
    const type = inferTypeFromContext(title, url, fallbackType);
    const episodeNumber = type === 'episode' ? extractEpisodeNumFromText(`${title} ${url}`) : undefined;

    items.push({
      id: Buffer.from(url).toString('base64url'),
      title,
      url,
      poster,
      widePoster: /-large(\.\w+)$/i.test(poster) ? poster : undefined,
      type,
      ...(episodeNumber ? {episodeNumber} : {}),
      badge: sourceName,
      sourceId,
      sourceName,
    });
  };

  for (const selector of candidateSelectors) {
    $(selector).each((_, node) => {
      if (items.length >= 80) return false;
      extractCard($(node));
    });
    if (items.length >= 28) break;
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

      for (const sec of enabledSections.slice(0, 8)) {
        try {
          const fallbackType: MediaType =
            sec.targetType === 'movies'
              ? 'movie'
              : sec.targetType === 'latest'
                ? 'episode'
                : 'series';
          const origin = new URL(sec.url).origin;
          const htmlPage1 = await fetchExternalHtml(sec.url);
          const collectedRaw: MediaItem[] = parseMediaCardsFromHtml(
            htmlPage1,
            sec.url,
            src.id,
            src.name,
            fallbackType,
          );

          // Automatically pull page 2 when available for parity with the primary official site
          const nextUrl = findNextPageUrl(htmlPage1, sec.url, origin);
          if (nextUrl && collectedRaw.length >= 8) {
            try {
              const htmlPage2 = await fetchExternalHtml(nextUrl, 1);
              const page2Items = parseMediaCardsFromHtml(
                htmlPage2,
                nextUrl,
                src.id,
                src.name,
                fallbackType,
              );
              collectedRaw.push(...page2Items);
            } catch {
              // Page 2 optional — continue with page 1
            }
          }

          const {unique, skippedCount} = dedupe.filterUnique(collectedRaw);
          totalImported += unique.length;
          totalSkipped += skippedCount;

          if (unique.length === 0) continue;

          // Route every unique item naturally into the merged platform catalog by its true inferred type
          for (const item of unique) {
            if (item.type === 'movie') {
              movies.push(item);
            } else if (item.type === 'episode') {
              latestEpisodes.push(item);
            } else {
              allSeries.push(item);
            }
          }

          customSections.push({
            id: `${src.id}_${sec.id}`,
            title: sec.title,
            subtitle: `مستورد تلقائياً من ${src.name} · بدون تكرار`,
            sourceName: src.name,
            items: unique.slice(0, 36),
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
    $('h1').first().text().replace(/\s+/g, ' ').trim() ||
    $('meta[property="og:title"]').attr('content')?.trim() ||
    'مسلسل';
  const cover =
    toAbsoluteUrl($('meta[property="og:image"]').attr('content'), seriesUrl) ||
    extractCardPoster($('.poster, .cover, .single-poster, article').first(), seriesUrl);
  const story =
    $('meta[property="og:description"]').attr('content')?.trim() ||
    $('.story, .description, .entry-content p, .sinopsis, .plot').first().text().trim() ||
    '';

  const cast: string[] = [];
  $('.cast a, .actors a, .stars a, [itemprop="actor"]').each((_, node) => {
    const actor = $(node).text().replace(/\s+/g, ' ').trim();
    if (actor && actor.length > 1 && actor.length < 50 && !cast.includes(actor)) {
      cast.push(actor);
    }
  });

  const episodes: MediaItem[] = [];
  const seen = new Set<string>();

  const registerEpisode = (href: string, text: string, epPoster: string) => {
    if (!href || !href.startsWith(origin) || seen.has(href) || href === seriesUrl) return;
    if (!/حلقة|حلقه|episode|ep/i.test(`${text} ${href}`)) return;
    seen.add(href);
    const epNum = extractEpisodeNumFromText(`${text} ${href}`);
    episodes.push({
      id: Buffer.from(href).toString('base64url'),
      title: text || `الحلقة ${epNum || episodes.length + 1}`,
      url: href,
      poster: epPoster || cover,
      type: 'episode',
      ...(epNum ? {episodeNumber: epNum} : {}),
    });
  };

  $('.block-post, .posterThumb, .episode, .ep-item, .episodes-list li, article').each((_, node) => {
    const el = $(node);
    const a = el.is('a') ? el : el.find('a[href]').first();
    const href = toAbsoluteUrl(a.attr('href'), seriesUrl);
    const text =
      el.find('.title, .Title, h2, h3, h4').first().text().replace(/\s+/g, ' ').trim() ||
      a.attr('title')?.trim() ||
      a.text().replace(/\s+/g, ' ').trim();
    const epPoster = extractCardPoster(el, seriesUrl) || cover;
    registerEpisode(href, text, epPoster);
  });

  $('a[href]').each((_, node) => {
    const a = $(node);
    const href = toAbsoluteUrl(a.attr('href'), seriesUrl);
    const text = a.text().replace(/\s+/g, ' ').trim();
    registerEpisode(href, text, cover);
  });

  const grouped = groupEpisodesBySeason(episodes, title);

  return {
    title,
    url: seriesUrl,
    cover,
    story,
    cast: cast.slice(0, 12),
    episodes: grouped.orderedEpisodes,
    seasons: grouped.seasons,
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
