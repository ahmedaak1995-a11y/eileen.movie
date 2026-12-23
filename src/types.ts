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
  season?: number;
  seasonLabel?: string;
  isCustom?: boolean;
  sourceId?: string;
  sourceName?: string;
}

export interface SeriesSeason {
  number: number;
  label: string;
  episodes: MediaItem[];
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

export interface CastMember {
  name: string;
  url?: string;
}

export interface SeriesDetail {
  title: string;
  url: string;
  cover: string;
  story: string;
  cast: string[];
  castLinks?: CastMember[];
  episodes: MediaItem[];
  seasons?: SeriesSeason[];
}

export interface WatchDetail {
  title: string;
  url: string;
  type: 'episode' | 'movie';
  poster: string;
  story: string;
  cast: string[];
  castLinks?: CastMember[];
  seriesTitle?: string;
  seriesUrl?: string;
  episodeNumber?: string;
  servers: WatchServer[];
  episodes: MediaItem[];
  seasons?: SeriesSeason[];
  nextEpisode?: MediaItem | null;
  prevEpisode?: MediaItem | null;
}

export interface ActorFilmographyResponse {
  ok: boolean;
  name: string;
  normalizedName: string;
  actorUrl?: string;
  total: number;
  seriesCount: number;
  moviesCount: number;
  works: MediaItem[];
  indexedActorsCount: number;
  updatedAt: number;
}

export interface CustomSectionCatalog {
  id: string;
  title: string;
  subtitle?: string;
  sourceName?: string;
  items: MediaItem[];
}

export interface HomeCatalog {
  featured: MediaItem[];
  latestEpisodes: MediaItem[];
  movies: MediaItem[];
  allSeries: MediaItem[];
  completedSeries: MediaItem[];
  customSections?: CustomSectionCatalog[];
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

export interface WatchedEpisodeEntry {
  url: string;
  title: string;
  seriesUrl?: string;
  episodeNumber?: string;
  watched: boolean;
  updatedAt: number;
}

export type WatermarkPosition = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';
export type PlayerLogoSize = 'sm' | 'md' | 'lg' | 'xl';
export type PlayerLogoFrame = 'none' | 'rounded' | 'circle' | 'glass' | 'crimson';
export type IntroEffect = 'cinema-zoom' | 'crimson-burst' | 'focus-reveal' | 'anamorphic-rise';

export type IntroTextEffect =
  | 'word-cascade'
  | 'typewriter-cinema'
  | 'blur-emerge'
  | 'gold-shimmer'
  | 'split-curtain'
  | 'neon-pulse'
  | 'zoom-impact'
  | 'rise-dramatic'
  | 'letter-spread'
  | 'wave-drift'
  | 'cinema-gold-dust'
  | 'crimson-slice'
  | 'filmstrip-roll'
  | 'mirror-reflect'
  | 'ember-rise'
  | 'royal-stamp'
  | 'glitch-cinema'
  | 'spotlight-sweep';

export type LogoTextEffectId =
  | 'slide-left'
  | 'slide-right'
  | 'unfold-horizontal'
  | 'blur-emerge'
  | 'glow-sweep'
  | 'rise-up'
  | 'drop-down'
  | 'zoom-reveal'
  | 'typewriter'
  | 'marquee-loop'
  | 'cinema-fade'
  | 'letter-spread'
  | 'filmstrip-slide'
  | 'neon-glow-pulse'
  | 'gold-sweep'
  | 'split-curtain'
  | 'ember-rise'
  | 'wave-float'
  | 'stamp-pop'
  | 'glass-shimmer';

export interface LogoTextConfig {
  enabled: boolean;
  text: string;
  effect: LogoTextEffectId;
  displayMode: 'once' | 'repeat' | 'permanent';
  position: 'left' | 'right' | 'bottom' | 'top';
  durationSeconds: number;
  intervalSeconds: number;
  textColor: string;
  bgStyle: 'glass' | 'crimson' | 'transparent';
  fontSize: 'sm' | 'md' | 'lg';
  glowColor?: string;
  animationSpeed?: number;
  letterSpacing?: 'normal' | 'wide' | 'wider';
  fontWeight?: 'semibold' | 'bold' | 'black';
  borderStyle?: 'none' | 'subtle' | 'crimson' | 'gold';
}

export interface SiteSectionTitles {
  continueWatching?: string;
  latestEpisodes?: string;
  allSeries?: string;
  movies?: string;
  completedSeries?: string;
}

export interface SiteControlsConfig {
  showHero?: boolean;
  showContinueWatching?: boolean;
  showLatestEpisodes?: boolean;
  showAllSeries?: boolean;
  showMovies?: boolean;
  showCompletedSeries?: boolean;
  showCustomSections?: boolean;
  showFavoritesNav?: boolean;
  showDownloadNav?: boolean;
  showSearchButton?: boolean;
  showAccountButton?: boolean;
  showTvClock?: boolean;
  announcementEnabled?: boolean;
  announcementText?: string;
  announcementBg?: 'crimson' | 'gold' | 'obsidian';
  heroShowBadge?: boolean;
  heroShowDescription?: boolean;
  accentColor?: string;
  goldColor?: string;
  footerText?: string;
  sectionTitles?: SiteSectionTitles;
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  tvDefaultFocusGlow?: boolean;
}

export interface SiteSettings {
  siteName: string;
  tagline: string;
  logoUrl?: string;
  introEnabled: boolean;
  introDurationMs: number;
  introSubtitle: string;
  introRibbonText?: string;
  introShowRibbon?: boolean;
  introShowLogo?: boolean;
  introLogoScale?: number;
  introBgOverlayOpacity?: number;
  introVideoOpacity?: number;
  introBackdropUrl?: string;
  introEffect?: IntroEffect;
  introTextEffect?: IntroTextEffect;
  introTitleEffect?: IntroTextEffect;
  introGlowColor?: string;
  introTextSize?: 'sm' | 'md' | 'lg';
  introShowFilmstrip?: boolean;
  introShowDivider?: boolean;
  introShowSkipButton?: boolean;
  introOncePerSession?: boolean;
  introVideoUrl?: string;
  heroRotateMs: number;
  autoPlayNextEpisode: boolean;
  showPlayerWatermark: boolean;
  watermarkPosition: WatermarkPosition;
  playerLogoEffect?: string;
  playerLogoSpeed?: number;
  playerLogoSize?: PlayerLogoSize;
  playerLogoOpacity?: number;
  playerLogoFrame?: PlayerLogoFrame;
  logoText?: LogoTextConfig;
  siteControls?: SiteControlsConfig;
  syncIntervalMinutes: number;
  disabledServers: string[];
  serverOrder: string[];
  externalAppBanner: string;
  appDownloadUrl?: string;
  configUpdatedAt?: number;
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

export interface ExternalSourceSection {
  id: string;
  title: string;
  url: string;
  targetType: 'latest' | 'series' | 'movies' | 'section';
  enabled: boolean;
  previewCount?: number;
}

export interface ExternalSourceConfig {
  id: string;
  name: string;
  baseUrl: string;
  enabled: boolean;
  autoSync: boolean;
  sections: ExternalSourceSection[];
  lastSyncedAt?: number;
  lastImportedCount?: number;
  lastSkippedDuplicates?: number;
  createdAt: number;
  updatedAt: number;
}

export interface AndroidBridgeSettings {
  enabled: boolean;
  packageName: string;
  minVersionCode: number;
  silentSyncIntervalMinutes: number;
  requireToken: boolean;
  hasToken: boolean;
  tokenPreview?: string;
  otaBanner?: string;
}

export interface AdminSnapshot {
  settings: SiteSettings;
  curatedOverrides: MediaItem[];
  hiddenUrls: string[];
  customMedia: CustomMediaEntry[];
  externalSources: ExternalSourceConfig[];
  androidBridge: AndroidBridgeSettings;
  updatedAt: number;
}

export type AutomationJobId =
  | 'upstream_sync'
  | 'external_sources'
  | 'android_bridge'
  | 'api_v4_gateway'
  | 'api_v3_gateway'
  | 'firestore_sync'
  | 'actor_index';

export interface AutomationJobStatus {
  id: AutomationJobId;
  name: string;
  description: string;
  enabled: boolean;
  intervalSeconds: number;
  running: boolean;
  lastStatus: 'idle' | 'ok' | 'warn' | 'error';
  lastRunAt: number | null;
  nextRunAt: number | null;
  durationMs: number;
  runCount: number;
  lastSummary: string;
}

export interface AutomationLogEntry {
  id: string;
  jobId: AutomationJobId;
  status: 'ok' | 'warn' | 'error';
  summary: string;
  durationMs: number;
  timestamp: number;
}

