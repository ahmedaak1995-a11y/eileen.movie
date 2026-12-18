import fs from 'fs';
import path from 'path';
import type {
  AdminSnapshot,
  CustomMediaEntry,
  MediaItem,
  SiteSettings,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'admin-store.json');

export const DEFAULT_SERVER_ORDER = [
  'arab hd',
  'estream',
  'express',
  'red hd',
  'box',
  'now',
  'pro hd',
  'ok',
  'dailymotion',
  'facebook',
  'pro',
  'youtube',
];

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'ايلين سينما',
  tagline: 'عالم الدراما والأفلام التركية',
  introEnabled: true,
  introDurationMs: 2600,
  introSubtitle: 'عالم الدراما والأفلام التركية',
  heroRotateMs: 7000,
  autoPlayNextEpisode: true,
  showPlayerWatermark: true,
  watermarkPosition: 'top-right',
  syncIntervalMinutes: 2,
  disabledServers: [],
  serverOrder: DEFAULT_SERVER_ORDER,
  externalAppBanner: 'متصل بمنصة ايلين عبر API v2 الموحد',
};

export interface PlatformUpdateEvent {
  revision: number;
  reason: 'catalog' | 'settings' | 'curated' | 'hidden' | 'custom_media' | 'sync';
  timestamp: number;
}

let platformRevision = Date.now();
const updateListeners = new Set<(ev: PlatformUpdateEvent) => void>();

export function getPlatformRevision(): number {
  return platformRevision;
}

export function bumpPlatformRevision(
  reason: PlatformUpdateEvent['reason'] = 'catalog',
): PlatformUpdateEvent {
  platformRevision = Math.max(platformRevision + 1, Date.now());
  const event: PlatformUpdateEvent = {
    revision: platformRevision,
    reason,
    timestamp: Date.now(),
  };
  for (const listener of updateListeners) {
    try {
      listener(event);
    } catch {
      // Ignore closed subscriber errors
    }
  }
  return event;
}

export function subscribePlatformUpdates(
  listener: (ev: PlatformUpdateEvent) => void,
): () => void {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
}

const DEFAULT_SNAPSHOT: AdminSnapshot = {
  settings: DEFAULT_SITE_SETTINGS,
  curatedOverrides: [],
  hiddenUrls: [],
  customMedia: [],
  updatedAt: Date.now(),
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
  }
}

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function readSnapshotFromDisk(): AdminSnapshot {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return structuredClone(DEFAULT_SNAPSHOT);
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AdminSnapshot>;
    return {
      settings: {
        ...DEFAULT_SITE_SETTINGS,
        ...(parsed.settings || {}),
        disabledServers: Array.isArray(parsed.settings?.disabledServers)
          ? parsed.settings.disabledServers.map((s) => String(s).toLowerCase()).slice(0, 30)
          : [],
        serverOrder:
          Array.isArray(parsed.settings?.serverOrder) && parsed.settings.serverOrder.length > 0
            ? parsed.settings.serverOrder.map((s) => String(s).toLowerCase()).slice(0, 30)
            : DEFAULT_SERVER_ORDER,
      },
      curatedOverrides: Array.isArray(parsed.curatedOverrides)
        ? parsed.curatedOverrides.slice(0, 30)
        : [],
      hiddenUrls: Array.isArray(parsed.hiddenUrls)
        ? parsed.hiddenUrls.map((u) => String(u)).slice(0, 500)
        : [],
      customMedia: Array.isArray(parsed.customMedia)
        ? parsed.customMedia.slice(0, 200)
        : [],
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return structuredClone(DEFAULT_SNAPSHOT);
  }
}

let cachedSnapshot: AdminSnapshot = readSnapshotFromDisk();

function persistSnapshot(
  next: AdminSnapshot,
  reason: PlatformUpdateEvent['reason'] = 'catalog',
) {
  ensureDataDir();
  cachedSnapshot = {...next, updatedAt: Date.now()};
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cachedSnapshot, null, 2), {encoding: 'utf8', mode: 0o600});
  fs.renameSync(tmpPath, STORE_PATH);
  bumpPlatformRevision(reason);
}

export function getAdminSnapshot(): AdminSnapshot {
  return cachedSnapshot;
}

export function getSiteSettings(): SiteSettings {
  return cachedSnapshot.settings;
}

export function updateSiteSettings(partial: Partial<SiteSettings>): SiteSettings {
  const current = cachedSnapshot.settings;
  const introDurationMs =
    typeof partial.introDurationMs === 'number'
      ? Math.max(1600, Math.min(8000, Math.round(partial.introDurationMs)))
      : current.introDurationMs;
  const heroRotateMs =
    typeof partial.heroRotateMs === 'number'
      ? Math.max(3000, Math.min(20000, Math.round(partial.heroRotateMs)))
      : current.heroRotateMs;
  const syncIntervalMinutes =
    typeof partial.syncIntervalMinutes === 'number'
      ? Math.max(1, Math.min(60, Math.round(partial.syncIntervalMinutes)))
      : current.syncIntervalMinutes;

  const nextSettings: SiteSettings = {
    siteName: clampString(partial.siteName, 80, current.siteName) || DEFAULT_SITE_SETTINGS.siteName,
    tagline: clampString(partial.tagline, 160, current.tagline),
    introEnabled:
      typeof partial.introEnabled === 'boolean' ? partial.introEnabled : current.introEnabled,
    introDurationMs,
    introSubtitle:
      clampString(partial.introSubtitle, 140, current.introSubtitle) ||
      DEFAULT_SITE_SETTINGS.introSubtitle,
    heroRotateMs,
    autoPlayNextEpisode:
      typeof partial.autoPlayNextEpisode === 'boolean'
        ? partial.autoPlayNextEpisode
        : current.autoPlayNextEpisode,
    showPlayerWatermark:
      typeof partial.showPlayerWatermark === 'boolean'
        ? partial.showPlayerWatermark
        : current.showPlayerWatermark,
    watermarkPosition:
      partial.watermarkPosition === 'top-left' ? 'top-left' : current.watermarkPosition,
    syncIntervalMinutes,
    disabledServers: Array.isArray(partial.disabledServers)
      ? partial.disabledServers.map((s) => clampString(s, 40).toLowerCase()).filter(Boolean)
      : current.disabledServers,
    serverOrder:
      Array.isArray(partial.serverOrder) && partial.serverOrder.length > 0
        ? partial.serverOrder.map((s) => clampString(s, 40).toLowerCase()).filter(Boolean)
        : current.serverOrder,
    externalAppBanner: clampString(partial.externalAppBanner, 180, current.externalAppBanner),
  };

  persistSnapshot(
    {
      ...cachedSnapshot,
      settings: nextSettings,
    },
    'settings',
  );
  return nextSettings;
}

export function addOrUpdateCuratedItem(item: MediaItem): MediaItem[] {
  const safeUrl = clampString(item.url, 600);
  if (!safeUrl || (!isSafeHttpUrl(safeUrl) && !safeUrl.startsWith('eilin://'))) {
    throw new Error('رابط العنصر غير صالح');
  }
  const clean: MediaItem = {
    id: clampString(item.id, 180) || Buffer.from(safeUrl).toString('base64url'),
    title: clampString(item.title, 260) || 'عمل مميز',
    url: safeUrl,
    poster: isSafeHttpUrl(item.poster) || item.poster.startsWith('/') ? clampString(item.poster, 600) : '',
    ...(item.widePoster && (isSafeHttpUrl(item.widePoster) || item.widePoster.startsWith('/'))
      ? {widePoster: clampString(item.widePoster, 600)}
      : {}),
    type: item.type === 'movie' || item.type === 'series' ? item.type : 'episode',
    ...(item.episodeNumber ? {episodeNumber: clampString(item.episodeNumber, 32)} : {}),
    badge: clampString(item.badge, 64) || 'مختارات الإدارة',
    pickReason: 'daily',
    ...(item.isCustom ? {isCustom: true} : {}),
  };

  const filtered = cachedSnapshot.curatedOverrides.filter((c) => c.url !== clean.url);
  const next = [clean, ...filtered].slice(0, 24);
  persistSnapshot({...cachedSnapshot, curatedOverrides: next}, 'curated');
  return next;
}

export function removeCuratedItem(url: string): MediaItem[] {
  const next = cachedSnapshot.curatedOverrides.filter((c) => c.url !== url);
  persistSnapshot({...cachedSnapshot, curatedOverrides: next}, 'curated');
  return next;
}

export function reorderCuratedItems(urls: string[]): MediaItem[] {
  const map = new Map(cachedSnapshot.curatedOverrides.map((c) => [c.url, c]));
  const ordered: MediaItem[] = [];
  for (const url of urls) {
    const found = map.get(url);
    if (found) {
      ordered.push(found);
      map.delete(url);
    }
  }
  for (const rest of map.values()) {
    ordered.push(rest);
  }
  persistSnapshot({...cachedSnapshot, curatedOverrides: ordered}, 'curated');
  return ordered;
}

export function toggleHiddenUrl(url: string, hidden: boolean): string[] {
  const cleanUrl = clampString(url, 600);
  if (!cleanUrl) return cachedSnapshot.hiddenUrls;
  const set = new Set(cachedSnapshot.hiddenUrls);
  if (hidden) {
    set.add(cleanUrl);
  } else {
    set.delete(cleanUrl);
  }
  const next = [...set].slice(0, 500);
  persistSnapshot({...cachedSnapshot, hiddenUrls: next}, 'hidden');
  return next;
}

export function upsertCustomMedia(entryInput: Partial<CustomMediaEntry>): CustomMediaEntry {
  const now = Date.now();
  const id =
    clampString(entryInput.id, 100).replace(/[^a-zA-Z0-9_-]/g, '') ||
    `custom_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const existing = cachedSnapshot.customMedia.find((c) => c.id === id);
  const type =
    entryInput.type === 'movie' || entryInput.type === 'series' ? entryInput.type : 'episode';

  const cleanServers = Array.isArray(entryInput.servers)
    ? entryInput.servers
        .filter((s) => s && isSafeHttpUrl(s.url))
        .map((s, idx) => ({
          name: clampString(s.name, 40) || `eilin-srv-${idx + 1}`,
          label: clampString(s.label, 80) || clampString(s.name, 40) || `سيرفر ${idx + 1}`,
          url: clampString(s.url, 1200),
          mode: (s.mode === 'mp4' || s.mode === 'iframe' ? s.mode : 'hls') as
            | 'hls'
            | 'mp4'
            | 'iframe',
          quality: clampString(s.quality, 40) || '4K / Full HD',
        }))
    : [];

  const cleanEpisodes = Array.isArray(entryInput.episodes)
    ? entryInput.episodes
        .filter((ep) => ep && clampString(ep.title, 200))
        .map((ep, idx) => ({
          id:
            clampString(ep.id, 100).replace(/[^a-zA-Z0-9_-]/g, '') ||
            `ep_${idx + 1}_${now.toString(36)}`,
          title: clampString(ep.title, 240),
          episodeNumber: clampString(ep.episodeNumber, 24) || String(idx + 1),
          poster:
            ep.poster && (isSafeHttpUrl(ep.poster) || ep.poster.startsWith('/'))
              ? clampString(ep.poster, 600)
              : undefined,
          servers: Array.isArray(ep.servers)
            ? ep.servers
                .filter((s) => s && isSafeHttpUrl(s.url))
                .map((s, sIdx) => ({
                  name: clampString(s.name, 40) || `eilin-srv-${sIdx + 1}`,
                  label: clampString(s.label, 80) || `سيرفر ${sIdx + 1}`,
                  url: clampString(s.url, 1200),
                  mode: (s.mode === 'mp4' || s.mode === 'iframe' ? s.mode : 'hls') as
                    | 'hls'
                    | 'mp4'
                    | 'iframe',
                  quality: clampString(s.quality, 40) || 'Full HD',
                }))
            : [],
        }))
    : [];

  const entry: CustomMediaEntry = {
    id,
    title: clampString(entryInput.title, 260) || 'عمل جديد',
    type,
    poster:
      entryInput.poster && (isSafeHttpUrl(entryInput.poster) || entryInput.poster.startsWith('/'))
        ? clampString(entryInput.poster, 600)
        : '/assets/splash-backdrop-4k.jpg',
    widePoster:
      entryInput.widePoster &&
      (isSafeHttpUrl(entryInput.widePoster) || entryInput.widePoster.startsWith('/'))
        ? clampString(entryInput.widePoster, 600)
        : undefined,
    story: clampString(entryInput.story, 2000),
    cast: Array.isArray(entryInput.cast)
      ? entryInput.cast.map((c) => clampString(c, 80)).filter(Boolean).slice(0, 20)
      : [],
    badge: clampString(entryInput.badge, 64) || 'حصري على ايلين',
    featured: Boolean(entryInput.featured),
    servers: cleanServers,
    episodes: cleanEpisodes,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const nextList = [entry, ...cachedSnapshot.customMedia.filter((c) => c.id !== id)];
  persistSnapshot({...cachedSnapshot, customMedia: nextList}, 'custom_media');
  return entry;
}

export function deleteCustomMedia(id: string): CustomMediaEntry[] {
  const nextList = cachedSnapshot.customMedia.filter((c) => c.id !== id);
  persistSnapshot({...cachedSnapshot, customMedia: nextList}, 'custom_media');
  return nextList;
}

export function customEntryUrl(id: string): string {
  return `eilin://custom/${id}`;
}

export function customEpisodeUrl(seriesId: string, epId: string): string {
  return `eilin://custom/${seriesId}/ep/${epId}`;
}

export function customEntryToMediaItem(entry: CustomMediaEntry): MediaItem {
  const url = customEntryUrl(entry.id);
  return {
    id: Buffer.from(url).toString('base64url'),
    title: entry.title,
    url,
    poster: entry.poster,
    widePoster: entry.widePoster,
    type: entry.type,
    badge: entry.badge,
    description: entry.story,
    pickReason: entry.featured ? 'daily' : undefined,
    isCustom: true,
  };
}
