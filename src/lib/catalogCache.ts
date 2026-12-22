import type {HomeCatalog, SiteSettings} from '../types.ts';
import {
  DEFAULT_APP_DOWNLOAD_URL,
  DEFAULT_INTRO_VIDEO_URL,
  EILIN_LOGO_URL,
} from './branding.ts';

const HOME_CACHE_KEY = 'eilin_home_catalog_cache_v2';
const SITE_CONFIG_CACHE_KEY = 'eilin_site_config_cache_v2';
const LEGACY_LOGO_TOKEN = 'file_00000000b350821096abf36b52a2a2fc_330eb1f4';

interface CacheEnvelope<T> {
  savedAt: number;
  data: T;
}

export function normalizeBrandLogoUrl(url?: string): string {
  const clean = (url || '').trim();
  if (!clean || clean.includes(LEGACY_LOGO_TOKEN)) {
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
