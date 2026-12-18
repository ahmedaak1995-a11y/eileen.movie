export type MediaType = 'episode' | 'series' | 'movie';

export interface MediaItem {
  id: string;
  title: string;
  url: string;
  poster: string;
  widePoster?: string;
  type: MediaType;
  episodeNumber?: string;
  badge?: string;
  seriesSlug?: string;
  pickReason?: 'latest' | 'daily';
  description?: string;
  isCustom?: boolean;
}

export interface WatchServer {
  name: string;
  label: string;
  id: string;
  priority: number;
  kind: 'hls-capable' | 'mp4-capable' | 'embed';
}

export interface ResolvedStream {
  name: string;
  label?: string;
  mode: 'hls' | 'mp4' | 'iframe' | 'unavailable';
  url: string;
  proxyUrl?: string;
  embedUrl?: string;
  preferProxy?: boolean;
  quality?: string;
  error?: string;
  isAdFree?: boolean;
}

export interface SeriesDetail {
  title: string;
  url: string;
  cover: string;
  story: string;
  cast: string[];
  episodes: MediaItem[];
}

export interface WatchDetail {
  title: string;
  url: string;
  type: 'episode' | 'movie';
  poster: string;
  story: string;
  cast: string[];
  seriesTitle?: string;
  seriesUrl?: string;
  episodeNumber?: string;
  servers: WatchServer[];
  episodes: MediaItem[];
  nextEpisode?: MediaItem | null;
  prevEpisode?: MediaItem | null;
}

export interface HomeCatalog {
  featured: MediaItem[];
  latestEpisodes: MediaItem[];
  movies: MediaItem[];
  allSeries: MediaItem[];
  completedSeries: MediaItem[];
  fetchedAt: number;
  dailyDate?: string;
}

export interface WatchHistoryItem {
  url: string;
  title: string;
  poster: string;
  type: 'episode' | 'movie';
  seriesTitle?: string;
  seriesUrl?: string;
  episodeNumber?: string;
  progressSeconds: number;
  durationSeconds: number;
  updatedAt: number;
}

export interface SiteSettings {
  siteName: string;
  tagline: string;
  introEnabled: boolean;
  introDurationMs: number;
  introSubtitle: string;
  heroRotateMs: number;
  autoPlayNextEpisode: boolean;
  showPlayerWatermark: boolean;
  watermarkPosition: 'top-right' | 'top-left';
  syncIntervalMinutes: number;
  disabledServers: string[];
  serverOrder: string[];
  externalAppBanner: string;
}

export interface CustomServerEntry {
  name: string;
  label: string;
  url: string;
  mode: 'hls' | 'mp4' | 'iframe';
  quality?: string;
}

export interface CustomEpisodeEntry {
  id: string;
  title: string;
  episodeNumber: string;
  poster?: string;
  servers: CustomServerEntry[];
}

export interface CustomMediaEntry {
  id: string;
  title: string;
  type: MediaType;
  poster: string;
  widePoster?: string;
  story: string;
  cast: string[];
  badge?: string;
  featured: boolean;
  servers: CustomServerEntry[];
  episodes: CustomEpisodeEntry[];
  createdAt: number;
  updatedAt: number;
}

export interface AdminSnapshot {
  settings: SiteSettings;
  curatedOverrides: MediaItem[];
  hiddenUrls: string[];
  customMedia: CustomMediaEntry[];
  updatedAt: number;
}
