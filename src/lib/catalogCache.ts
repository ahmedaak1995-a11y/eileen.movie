import type {HomeCatalog, SiteSettings} from '../types.ts';
import {
  DEFAULT_APP_DOWNLOAD_URL,
  DEFAULT_INTRO_VIDEO_URL,
  EILIN_LOGO_URL,
} from './branding.ts';

const HOME_CACHE_KEY = 'eilin_home_catalog_cache_v2';
const SITE_CONFIG_CACHE_KEY = 'eilin_site_config_cache_v3';
const LEGACY_LOGO_TOKENS = [
  'file_00000000b350821096abf36b52a2a2fc_330eb1f4',
  'eileen_high_quality_under_1mb_4869af82',
];

interface CacheEnvelope<T> {
  savedAt: number;
  data: T;
}

export function extractConfigTimestampMs(cfg?: Partial<SiteSettings> | null): number {
  if (!cfg) return 0;
  if (typeof cfg.configUpdatedAt === 'number' && Number.isFinite(cfg.configUpdatedAt)) {
    return cfg.configUpdatedAt;
  }
  const maybeTs = (cfg as {updatedAt?: unknown}).updatedAt;
  if (typeof maybeTs === 'number' && Number.isFinite(maybeTs)) return maybeTs;
  if (maybeTs && typeof maybeTs === 'object') {
    const obj = maybeTs as {toMillis?: () => number; seconds?: number};
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function normalizeBrandLogoUrl(url?: string): string {
  const clean = (url || '').trim();
  if (!clean || LEGACY_LOGO_TOKENS.some((tok) => clean.includes(tok))) {
    return EILIN_LOGO_URL;
  }
  return clean;
}

export function normalizeBrandName(name?: string): string {
  const clean = (name || '').trim();
  if (!clean || clean === 'ايلين سينما' || clean === 'أيلين سينما') {
    return 'ايلين';
  }
  return clean;
}

export function normalizeSiteSettings(
  incoming: Partial<SiteSettings>,
  fallback: SiteSettings,
): SiteSettings {
  const incomingTs = extractConfigTimestampMs(incoming);
  const fallbackTs = extractConfigTimestampMs(fallback);
  const resolvedLogoText = incoming.logoText
    ? {
        ...(fallback.logoText || {
          enabled: false,
          text: 'ايلين',
          effect: 'slide-left' as const,
          displayMode: 'repeat' as const,
          position: 'left' as const,
          durationSeconds: 5,
          intervalSeconds: 12,
          textColor: '#FFFFFF',
          bgStyle: 'glass' as const,
          fontSize: 'sm' as const,
        }),
        ...incoming.logoText,
      }
    : fallback.logoText;

  return {
    ...fallback,
    ...incoming,
    siteName: normalizeBrandName(incoming.siteName ?? fallback.siteName),
    logoUrl: normalizeBrandLogoUrl(incoming.logoUrl ?? fallback.logoUrl),
    introVideoUrl:
      (incoming.introVideoUrl ?? fallback.introVideoUrl ?? DEFAULT_INTRO_VIDEO_URL).trim() ||
      DEFAULT_INTRO_VIDEO_URL,
    introSubtitle:
      (incoming.introSubtitle ?? fallback.introSubtitle ?? 'عالم الدراما التركية').trim() ||
      'عالم الدراما التركية',
    introTextEffect: incoming.introTextEffect || fallback.introTextEffect || 'word-cascade',
    introTitleEffect: incoming.introTitleEffect || fallback.introTitleEffect || 'gold-shimmer',
    introGlowColor: incoming.introGlowColor || fallback.introGlowColor || '#FF1E2D',
    introTextSize: incoming.introTextSize || fallback.introTextSize || 'md',
    introShowFilmstrip:
      typeof incoming.introShowFilmstrip === 'boolean'
        ? incoming.introShowFilmstrip
        : fallback.introShowFilmstrip ?? true,
    introRibbonText:
      typeof incoming.introRibbonText === 'string'
        ? incoming.introRibbonText
        : fallback.introRibbonText ?? 'عمل أصلي · جودة 4K HDR',
    introShowRibbon:
      typeof incoming.introShowRibbon === 'boolean'
        ? incoming.introShowRibbon
        : fallback.introShowRibbon ?? true,
    introShowLogo:
      typeof incoming.introShowLogo === 'boolean'
        ? incoming.introShowLogo
        : fallback.introShowLogo ?? true,
    introLogoScale:
      typeof incoming.introLogoScale === 'number' && Number.isFinite(incoming.introLogoScale)
        ? Math.max(0.65, Math.min(1.45, incoming.introLogoScale))
        : fallback.introLogoScale ?? 1,
    introBgOverlayOpacity:
      typeof incoming.introBgOverlayOpacity === 'number' &&
      Number.isFinite(incoming.introBgOverlayOpacity)
        ? Math.max(0.2, Math.min(0.95, incoming.introBgOverlayOpacity))
        : fallback.introBgOverlayOpacity ?? 0.72,
    introVideoOpacity:
      typeof incoming.introVideoOpacity === 'number' && Number.isFinite(incoming.introVideoOpacity)
        ? Math.max(0.15, Math.min(1, incoming.introVideoOpacity))
        : fallback.introVideoOpacity ?? 0.72,
    introBackdropUrl:
      typeof incoming.introBackdropUrl === 'string'
        ? incoming.introBackdropUrl.trim()
        : fallback.introBackdropUrl ?? '',
    introShowDivider:
      typeof incoming.introShowDivider === 'boolean'
        ? incoming.introShowDivider
        : fallback.introShowDivider ?? true,
    introShowSkipButton:
      typeof incoming.introShowSkipButton === 'boolean'
        ? incoming.introShowSkipButton
        : fallback.introShowSkipButton ?? false,
    introOncePerSession:
      typeof incoming.introOncePerSession === 'boolean'
        ? incoming.introOncePerSession
        : fallback.introOncePerSession ?? false,
    logoText: resolvedLogoText,
    siteControls: {
      ...(fallback.siteControls || {}),
      ...(incoming.siteControls || {}),
      sectionTitles: {
        ...(fallback.siteControls?.sectionTitles || {}),
        ...(incoming.siteControls?.sectionTitles || {}),
      },
    },
    configUpdatedAt: Math.max(incomingTs, fallbackTs) || undefined,
    appDownloadUrl: (() => {
      const candidate = (incoming.appDownloadUrl ?? fallback.appDownloadUrl ?? '').trim();
      return /^https?:\/\//i.test(candidate) ? candidate : DEFAULT_APP_DOWNLOAD_URL;
    })(),
  };
}

export function readCachedCatalog(maxAgeMs = 1000 * 60 * 60 * 24): HomeCatalog | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(HOME_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<HomeCatalog>;
    if (!parsed?.data || !Array.isArray(parsed.data.latestEpisodes)) return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCachedCatalog(data: HomeCatalog): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CacheEnvelope<HomeCatalog> = {
      savedAt: Date.now(),
      data,
    };
    window.localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota exceptions gracefully
  }
}

export function readCachedSiteConfig(maxAgeMs = 1000 * 60 * 60 * 24 * 7): Partial<SiteSettings> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SITE_CONFIG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<Partial<SiteSettings>>;
    if (!parsed?.data || typeof parsed.data !== 'object') return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

export function writeCachedSiteConfig(data: Partial<SiteSettings>): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: CacheEnvelope<Partial<SiteSettings>> = {
      savedAt: Date.now(),
      data,
    };
    window.localStorage.setItem(SITE_CONFIG_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota exceptions gracefully
  }
}
