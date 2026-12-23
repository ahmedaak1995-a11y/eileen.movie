import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import path from 'path';
import type {
  AdminSnapshot,
  AndroidBridgeSettings,
  AutomationJobId,
  AutomationJobStatus,
  AutomationLogEntry,
  CustomMediaEntry,
  ExternalSourceConfig,
  ExternalSourceSection,
  MediaItem,
  SiteSettings,
} from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'admin-store.json');
const MASTER_KEY_FILE = path.join(DATA_DIR, 'admin-session-secret.key');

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

export const LEGACY_LOGO_URLS = [
  '/assets/aistudio/file_00000000b350821096abf36b52a2a2fc_330eb1f4.png',
  '/assets/aistudio/eileen_high_quality_under_1mb_4869af82.jpg',
];
export const DEFAULT_LOGO_URL =
  '/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png';
export const DEFAULT_INTRO_VIDEO_URL = '/assets/eilin-intro-drama.mp4';
export const DEFAULT_APP_DOWNLOAD_URL = 'https://betadrop.app/i/fbzgTH';

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteName: 'ايلين',
  tagline: 'عالم الدراما التركية',
  logoUrl: DEFAULT_LOGO_URL,
  introEnabled: true,
  introDurationMs: 4200,
  introSubtitle: 'عالم الدراما التركية',
  introRibbonText: 'عمل أصلي · جودة 4K HDR',
  introShowRibbon: true,
  introShowLogo: true,
  introLogoScale: 1,
  introBgOverlayOpacity: 0.72,
  introVideoOpacity: 0.72,
  introBackdropUrl: '',
  introEffect: 'crimson-burst',
  introTextEffect: 'word-cascade',
  introTitleEffect: 'gold-shimmer',
  introGlowColor: '#FF1E2D',
  introTextSize: 'md',
  introShowFilmstrip: true,
  introShowDivider: true,
  introShowSkipButton: false,
  introOncePerSession: false,
  introVideoUrl: DEFAULT_INTRO_VIDEO_URL,
  heroRotateMs: 7000,
  autoPlayNextEpisode: true,
  showPlayerWatermark: true,
  watermarkPosition: 'top-right',
  playerLogoEffect: 'glow-crimson-pulse',
  playerLogoSpeed: 1,
  playerLogoSize: 'md',
  playerLogoOpacity: 0.95,
  playerLogoFrame: 'crimson',
  logoText: {
    enabled: false,
    text: 'ايلين',
    effect: 'slide-left',
    displayMode: 'repeat',
    position: 'left',
    durationSeconds: 5,
    intervalSeconds: 12,
    textColor: '#FFFFFF',
    bgStyle: 'glass',
    fontSize: 'sm',
    glowColor: '#FF1E2D',
    animationSpeed: 1,
    letterSpacing: 'normal',
    fontWeight: 'bold',
    borderStyle: 'crimson',
  },
  siteControls: {
    showHero: true,
    showContinueWatching: true,
    showLatestEpisodes: true,
    showAllSeries: true,
    showMovies: true,
    showCompletedSeries: true,
    showCustomSections: true,
    showFavoritesNav: true,
    showDownloadNav: true,
    showSearchButton: true,
    showAccountButton: true,
    showTvClock: true,
    announcementEnabled: false,
    announcementText: '',
    announcementBg: 'crimson',
    heroShowBadge: true,
    heroShowDescription: true,
    accentColor: '#FF1E2D',
    goldColor: '#F5D393',
    footerText: 'جميع الحقوق محفوظة لمنصة ايلين',
    sectionTitles: {
      continueWatching: 'تابع المشاهدة',
      latestEpisodes: 'أحدث الحلقات',
      allSeries: 'المسلسلات التركية',
      movies: 'الأفلام المترجمة',
      completedSeries: 'مسلسلات كاملة',
    },
    maintenanceMode: false,
    maintenanceMessage: 'المنصة تخضع لتحديث وتحسين شامل، سنعود خلال دقائق.',
    tvDefaultFocusGlow: true,
  },
  syncIntervalMinutes: 1,
  disabledServers: [],
  serverOrder: DEFAULT_SERVER_ORDER,
  externalAppBanner: 'متصل بمنصة ايلين عبر API v4.0.0 الموحد',
  appDownloadUrl: DEFAULT_APP_DOWNLOAD_URL,
  configUpdatedAt: 0,
};

export const DEFAULT_ANDROID_BRIDGE: AndroidBridgeSettings = {
  enabled: true,
  packageName: 'app.eilin.cinema',
  minVersionCode: 1,
  silentSyncIntervalMinutes: 2,
  requireToken: false,
  hasToken: false,
  tokenPreview: '',
  otaBanner: 'مزامنة صامتة نشطة مع منصة ايلين 4K',
};

export interface PlatformUpdateEvent {
  revision: number;
  reason:
    | 'catalog'
    | 'settings'
    | 'curated'
    | 'hidden'
    | 'custom_media'
    | 'sources'
    | 'android_bridge'
    | 'sync'
    | 'push';
  timestamp: number;
}

let platformRevision = Date.now();
const updateListeners = new Set<(ev: PlatformUpdateEvent) => void>();
let liveAndroidClients = 0;

export function incrementLiveAndroidClients() {
  liveAndroidClients += 1;
}

export function decrementLiveAndroidClients() {
  liveAndroidClients = Math.max(0, liveAndroidClients - 1);
}

export function getLiveAndroidClientsCount(): number {
  return liveAndroidClients;
}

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

// =========================================================================
// Real-Time Automation Engine Registry (tracks every fetch/push/sync script)
// =========================================================================
const DEFAULT_AUTOMATION_JOBS: Record<AutomationJobId, AutomationJobStatus> = {
  upstream_sync: {
    id: 'upstream_sync',
    name: 'سيرفر جلب المحتوى الرئيسي',
    description: 'يجلب أحدث الحلقات والأفلام والمسلسلات بصمت ويحدث الذاكرة المؤقتة تلقائياً.',
    enabled: true,
    intervalSeconds: 30,
    running: false,
    lastStatus: 'idle',
    lastRunAt: null,
    nextRunAt: null,
    durationMs: 0,
    runCount: 0,
    lastSummary: 'بانتظار أول دورة جلب تلقائية',
  },
  external_sources: {
    id: 'external_sources',
    name: 'سيرفر جلب المصادر الخارجية',
    description: 'يفحص ويجلب جميع المصادر الإضافية المفعلة مع منع التكرار وتحديث الأقسام تلقائياً.',
    enabled: true,
    intervalSeconds: 120,
    running: false,
    lastStatus: 'idle',
    lastRunAt: null,
    nextRunAt: null,
    durationMs: 0,
    runCount: 0,
    lastSummary: 'جاهز لفحص المصادر الخارجية المضافة',
  },
  android_bridge: {
    id: 'android_bridge',
    name: 'سيرفر البث اللحظي للأندرويد (SSE)',
    description: 'يرسل إشعارات المزامنة الصامتة فوراً لجميع أجهزة الأندرويد و TV المتصلة.',
    enabled: true,
    intervalSeconds: 60,
    running: false,
    lastStatus: 'ok',
    lastRunAt: Date.now(),
    nextRunAt: null,
    durationMs: 0,
    runCount: 0,
    lastSummary: 'قناة البث اللحظي نشطة بمفتاح X-API-Key الدائم',
  },
  api_v4_gateway: {
    id: 'api_v4_gateway',
    name: 'بوابة API v4.0 · OpenAPI 3.1.2',
    description: 'تحدث ملفات SDK والـ ETag ومواصفات OpenAPI v4.0 تلقائياً عند أي تعديل في القاعدة أو الإعدادات.',
    enabled: true,
    intervalSeconds: 60,
    running: false,
    lastStatus: 'ok',
    lastRunAt: Date.now(),
    nextRunAt: null,
    durationMs: 0,
    runCount: 0,
    lastSummary: 'يعمل بإصدار v4.0.0 مع توافق v3 و v2 و v1',
  },
  api_v3_gateway: {
    id: 'api_v3_gateway',
    name: 'بوابة API v3.0 · OpenAPI 3.1.1',
    description: 'مسار توافق خلفي لتطبيقات API v3 القديمة مع تحديث الـ ETag تلقائياً.',
    enabled: true,
    intervalSeconds: 60,
    running: false,
    lastStatus: 'ok',
    lastRunAt: Date.now(),
    nextRunAt: null,
    durationMs: 0,
    runCount: 0,
    lastSummary: 'يعمل بإصدار v4.0.0 (مسار توافق v3)',
  },
  firestore_sync: {
    id: 'firestore_sync',
    name: 'جسر قاعدة بيانات Firestore الحقيقية',
    description: 'يربط لوحة التحكم مباشرة بقاعدة البيانات السحابية ويعيد بناء الكاش عند التشغيل.',
    enabled: true,
    intervalSeconds: 60,
    running: false,
    lastStatus: 'idle',
    lastRunAt: null,
    nextRunAt: null,
    durationMs: 0,
    runCount: 0,
    lastSummary: 'جاهز للمزامنة الحية مع Firebase Firestore',
  },
  actor_index: {
    id: 'actor_index',
    name: 'سيكربت فهرسة أعمال الممثلين',
    description: 'يفحص أسماء طاقم التمثيل ويربط كل ممثل بجميع مسلسلاته وأفلامه المتاحة تلقائياً.',
    enabled: true,
    intervalSeconds: 600,
    running: false,
    lastStatus: 'idle',
    lastRunAt: null,
    nextRunAt: null,
    durationMs: 0,
    runCount: 0,
    lastSummary: 'جاهز لاكتشاف وفهرسة أعمال الممثلين',
  },
};

const automationJobs: Record<AutomationJobId, AutomationJobStatus> = structuredClone(
  DEFAULT_AUTOMATION_JOBS,
);
const automationLogs: AutomationLogEntry[] = [];
const MAX_AUTOMATION_LOGS = 40;
const automationListeners = new Set<() => void>();

function notifyAutomationListeners() {
  for (const listener of automationListeners) {
    try {
      listener();
    } catch {
      // Ignore closed subscriber
    }
  }
}

export function subscribeAutomationState(listener: () => void): () => void {
  automationListeners.add(listener);
  return () => {
    automationListeners.delete(listener);
  };
}

export function markAutomationJobRunning(jobId: AutomationJobId, running: boolean) {
  const job = automationJobs[jobId];
  if (!job) return;
  job.running = running;
  notifyAutomationListeners();
}

export function recordAutomationRun(
  jobId: AutomationJobId,
  status: 'ok' | 'warn' | 'error',
  summary: string,
  durationMs = 0,
  nextIntervalSeconds?: number,
) {
  const job = automationJobs[jobId];
  if (!job) return;
  const now = Date.now();
  const safeInterval =
    typeof nextIntervalSeconds === 'number' && nextIntervalSeconds > 0
      ? nextIntervalSeconds
      : job.intervalSeconds;
  job.running = false;
  job.intervalSeconds = safeInterval;
  job.lastStatus = status;
  job.lastRunAt = now;
  job.nextRunAt = now + safeInterval * 1000;
  job.durationMs = Math.max(0, Math.round(durationMs));
  job.runCount += 1;
  job.lastSummary = clampString(summary, 280, summary);

  automationLogs.unshift({
    id: `log_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    jobId,
    status,
    summary: job.lastSummary,
    durationMs: job.durationMs,
    timestamp: now,
  });
  if (automationLogs.length > MAX_AUTOMATION_LOGS) {
    automationLogs.length = MAX_AUTOMATION_LOGS;
  }
  notifyAutomationListeners();
}

export function getAutomationOverview() {
  return {
    jobs: Object.values(automationJobs).map((j) => ({...j})),
    logs: automationLogs.slice(0, 30).map((l) => ({...l})),
    revision: platformRevision,
    liveAndroidClients,
    timestamp: Date.now(),
  };
}

interface StoredSnapshot extends AdminSnapshot {
  androidTokenHash?: string;
  permanentApiKeyEncrypted?: string;
  permanentApiKeyHash?: string;
  permanentApiKeyCreatedAt?: number;
}

const DEFAULT_SNAPSHOT: StoredSnapshot = {
  settings: DEFAULT_SITE_SETTINGS,
  curatedOverrides: [],
  hiddenUrls: [],
  customMedia: [],
  externalSources: [],
  androidBridge: DEFAULT_ANDROID_BRIDGE,
  androidTokenHash: '',
  permanentApiKeyEncrypted: '',
  permanentApiKeyHash: '',
  permanentApiKeyCreatedAt: 0,
  updatedAt: Date.now(),
};

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true, mode: 0o700});
  }
}

export function isPrivateOrReservedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }
  const ipVer = net.isIP(lower);
  if (ipVer === 4) {
    const parts = lower.split('.').map(Number);
    if (parts[0] === 127 || parts[0] === 10 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  } else if (ipVer === 6) {
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80')
    ) {
      return true;
    }
  }
  return false;
}

export function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return !isPrivateOrReservedHost(u.hostname);
  } catch {
    return false;
  }
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function readSnapshotFromDisk(): StoredSnapshot {
  try {
    if (!fs.existsSync(STORE_PATH)) {
      return structuredClone(DEFAULT_SNAPSHOT);
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoredSnapshot>;
    return {
      settings: {
        ...DEFAULT_SITE_SETTINGS,
        ...(parsed.settings || {}),
        siteName:
          parsed.settings?.siteName === 'ايلين سينما' ||
          parsed.settings?.siteName === 'أيلين سينما'
            ? 'ايلين'
            : parsed.settings?.siteName || DEFAULT_SITE_SETTINGS.siteName,
        logoUrl:
          !parsed.settings?.logoUrl ||
          LEGACY_LOGO_URLS.some((u) => parsed.settings?.logoUrl?.includes(u))
            ? DEFAULT_LOGO_URL
            : parsed.settings.logoUrl,
        introVideoUrl: parsed.settings?.introVideoUrl || DEFAULT_INTRO_VIDEO_URL,
        introTextEffect: parsed.settings?.introTextEffect || 'word-cascade',
        introTitleEffect: parsed.settings?.introTitleEffect || 'gold-shimmer',
        introGlowColor: parsed.settings?.introGlowColor || '#FF1E2D',
        introTextSize: parsed.settings?.introTextSize || 'md',
        introShowFilmstrip:
          typeof parsed.settings?.introShowFilmstrip === 'boolean'
            ? parsed.settings.introShowFilmstrip
            : true,
        introRibbonText:
          typeof parsed.settings?.introRibbonText === 'string'
            ? parsed.settings.introRibbonText
            : DEFAULT_SITE_SETTINGS.introRibbonText,
        introShowRibbon:
          typeof parsed.settings?.introShowRibbon === 'boolean'
            ? parsed.settings.introShowRibbon
            : true,
        introShowLogo:
          typeof parsed.settings?.introShowLogo === 'boolean'
            ? parsed.settings.introShowLogo
            : true,
        introLogoScale:
          typeof parsed.settings?.introLogoScale === 'number'
            ? Math.max(0.65, Math.min(1.45, parsed.settings.introLogoScale))
            : 1,
        introBgOverlayOpacity:
          typeof parsed.settings?.introBgOverlayOpacity === 'number'
            ? Math.max(0.2, Math.min(0.95, parsed.settings.introBgOverlayOpacity))
            : 0.72,
        introVideoOpacity:
          typeof parsed.settings?.introVideoOpacity === 'number'
            ? Math.max(0.15, Math.min(1, parsed.settings.introVideoOpacity))
            : 0.72,
        introBackdropUrl:
          typeof parsed.settings?.introBackdropUrl === 'string'
            ? parsed.settings.introBackdropUrl
            : '',
        introShowDivider:
          typeof parsed.settings?.introShowDivider === 'boolean'
            ? parsed.settings.introShowDivider
            : true,
        introShowSkipButton: Boolean(parsed.settings?.introShowSkipButton),
        introOncePerSession: Boolean(parsed.settings?.introOncePerSession),
        logoText: {
          ...DEFAULT_SITE_SETTINGS.logoText!,
          ...(parsed.settings?.logoText || {}),
        },
        siteControls: {
          ...DEFAULT_SITE_SETTINGS.siteControls!,
          ...(parsed.settings?.siteControls || {}),
          sectionTitles: {
            ...DEFAULT_SITE_SETTINGS.siteControls!.sectionTitles!,
            ...(parsed.settings?.siteControls?.sectionTitles || {}),
          },
        },
        configUpdatedAt:
          typeof parsed.settings?.configUpdatedAt === 'number'
            ? parsed.settings.configUpdatedAt
            : Number(parsed.updatedAt) || 0,
        appDownloadUrl:
          parsed.settings?.appDownloadUrl && isSafeHttpUrl(parsed.settings.appDownloadUrl)
            ? parsed.settings.appDownloadUrl.trim().slice(0, 500)
            : DEFAULT_APP_DOWNLOAD_URL,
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
      externalSources: Array.isArray(parsed.externalSources)
        ? parsed.externalSources.slice(0, 25)
        : [],
      androidBridge: {
        ...DEFAULT_ANDROID_BRIDGE,
        ...(parsed.androidBridge || {}),
        hasToken: Boolean(parsed.androidTokenHash),
      },
      androidTokenHash: typeof parsed.androidTokenHash === 'string' ? parsed.androidTokenHash : '',
      permanentApiKeyEncrypted:
        typeof parsed.permanentApiKeyEncrypted === 'string' ? parsed.permanentApiKeyEncrypted : '',
      permanentApiKeyHash:
        typeof parsed.permanentApiKeyHash === 'string' ? parsed.permanentApiKeyHash : '',
      permanentApiKeyCreatedAt: Number(parsed.permanentApiKeyCreatedAt) || 0,
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return structuredClone(DEFAULT_SNAPSHOT);
  }
}

let cachedSnapshot: StoredSnapshot = readSnapshotFromDisk();

function getEncryptionKey(): Buffer {
  const envSecret = (process.env.EILIN_SESSION_SECRET || '').trim();
  let material = envSecret.length >= 16 ? envSecret : '';
  if (!material) {
    ensureDataDir();
    if (fs.existsSync(MASTER_KEY_FILE)) {
      const existing = fs.readFileSync(MASTER_KEY_FILE, 'utf8').trim();
      if (existing.length >= 32) material = existing;
    }
    if (!material) {
      material = crypto.randomBytes(48).toString('hex');
      fs.writeFileSync(MASTER_KEY_FILE, material, {encoding: 'utf8', mode: 0o600});
    }
  }
  return crypto.createHash('sha256').update(`eilin-perm-key-v1:${material}`, 'utf8').digest();
}

function encryptSecretValue(plain: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${enc.toString('base64url')}`;
}

function decryptSecretValue(payload: string): string | null {
  try {
    const parts = payload.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, encB64] = parts;
    const key = getEncryptionKey();
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const enc = Buffer.from(encB64, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

function writeSnapshotQuietly(next: StoredSnapshot) {
  ensureDataDir();
  cachedSnapshot = {...next, updatedAt: Date.now()};
  const tmpPath = `${STORE_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(cachedSnapshot, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  fs.renameSync(tmpPath, STORE_PATH);
}

/**
 * Ensures there is exactly ONE permanent, immutable master X-API-Key for Android & external clients.
 * If EILIN_API_KEY is set in environment variables, it takes precedence.
 * Otherwise, a cryptographically strong key is generated ONCE and stored AES-256-GCM encrypted.
 */
export function ensurePermanentApiKey(): {key: string; createdAt: number; preview: string} {
  const envKey = (process.env.EILIN_API_KEY || '').trim();
  if (envKey) {
    const preview =
      envKey.length > 14 ? `${envKey.slice(0, 8)}...${envKey.slice(-4)}` : 'env-key';
    return {key: envKey, createdAt: cachedSnapshot.permanentApiKeyCreatedAt || Date.now(), preview};
  }

  if (cachedSnapshot.permanentApiKeyEncrypted && cachedSnapshot.permanentApiKeyHash) {
    const existing = decryptSecretValue(cachedSnapshot.permanentApiKeyEncrypted);
    if (existing) {
      const preview = `${existing.slice(0, 12)}...${existing.slice(-4)}`;
      return {
        key: existing,
        createdAt: cachedSnapshot.permanentApiKeyCreatedAt || cachedSnapshot.updatedAt,
        preview,
      };
    }
  }

  const generated = `eilin_perm_${crypto.randomBytes(24).toString('base64url')}`;
  const encrypted = encryptSecretValue(generated);
  const hash = crypto.createHash('sha256').update(generated, 'utf8').digest('hex');
  const now = Date.now();
  const preview = `${generated.slice(0, 12)}...${generated.slice(-4)}`;

  writeSnapshotQuietly({
    ...cachedSnapshot,
    permanentApiKeyEncrypted: encrypted,
    permanentApiKeyHash: hash,
    permanentApiKeyCreatedAt: now,
    androidBridge: {
      ...cachedSnapshot.androidBridge,
      hasToken: true,
      tokenPreview: preview,
    },
  });

  return {key: generated, createdAt: now, preview};
}

export function getPermanentApiKey(): string {
  return ensurePermanentApiKey().key;
}

export function getPermanentApiKeyMeta(): {preview: string; createdAt: number; source: 'env' | 'store'} {
  const envKey = (process.env.EILIN_API_KEY || '').trim();
  const info = ensurePermanentApiKey();
  return {
    preview: info.preview,
    createdAt: info.createdAt,
    source: envKey ? 'env' : 'store',
  };
}

export function verifyPermanentApiKey(provided: string): boolean {
  const clean = provided.trim();
  if (!clean) return false;
  const envKey = (process.env.EILIN_API_KEY || '').trim();
  const providedHash = crypto.createHash('sha256').update(clean, 'utf8').digest();

  if (envKey) {
    const envHash = crypto.createHash('sha256').update(envKey, 'utf8').digest();
    if (crypto.timingSafeEqual(providedHash, envHash)) return true;
  }

  ensurePermanentApiKey();
  const storedHex = cachedSnapshot.permanentApiKeyHash;
  if (!storedHex) return false;
  const expectedBuf = Buffer.from(storedHex, 'hex');
  if (providedHash.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(providedHash, expectedBuf);
}

function persistSnapshot(
  next: StoredSnapshot,
  reason: PlatformUpdateEvent['reason'] = 'catalog',
) {
  writeSnapshotQuietly(next);
  bumpPlatformRevision(reason);
}

export function getAdminSnapshot(): AdminSnapshot {
  const {
    androidTokenHash: _hiddenHash,
    permanentApiKeyEncrypted: _hiddenEnc,
    permanentApiKeyHash: _hiddenPermHash,
    permanentApiKeyCreatedAt: _hiddenCreated,
    ...publicSnapshot
  } = cachedSnapshot;
  const meta = getPermanentApiKeyMeta();
  return {
    ...publicSnapshot,
    androidBridge: {
      ...cachedSnapshot.androidBridge,
      hasToken: true,
      tokenPreview: meta.preview,
    },
  };
}

export function getSiteSettings(): SiteSettings {
  return cachedSnapshot.settings;
}

export function getSiteSettingsUpdatedAt(): number {
  return cachedSnapshot.settings.configUpdatedAt || cachedSnapshot.updatedAt || Date.now();
}

export function getExternalSources(): ExternalSourceConfig[] {
  return cachedSnapshot.externalSources;
}

export function getAndroidBridgeSettings(): AndroidBridgeSettings {
  return {
    ...cachedSnapshot.androidBridge,
    hasToken: Boolean(cachedSnapshot.androidTokenHash),
  };
}

export function updateAndroidBridgeSettings(
  partial: Partial<AndroidBridgeSettings>,
): AndroidBridgeSettings {
  const cur = cachedSnapshot.androidBridge;
  const next: AndroidBridgeSettings = {
    enabled: typeof partial.enabled === 'boolean' ? partial.enabled : cur.enabled,
    packageName: clampString(partial.packageName, 120, cur.packageName) || 'app.eilin.cinema',
    minVersionCode:
      typeof partial.minVersionCode === 'number'
        ? Math.max(1, Math.min(999999, Math.round(partial.minVersionCode)))
        : cur.minVersionCode,
    silentSyncIntervalMinutes:
      typeof partial.silentSyncIntervalMinutes === 'number'
        ? Math.max(1, Math.min(60, Math.round(partial.silentSyncIntervalMinutes)))
        : cur.silentSyncIntervalMinutes,
    requireToken:
      typeof partial.requireToken === 'boolean' ? partial.requireToken : cur.requireToken,
    hasToken: Boolean(cachedSnapshot.androidTokenHash),
    tokenPreview: cur.tokenPreview || '',
    otaBanner: clampString(partial.otaBanner, 180, cur.otaBanner || ''),
  };

  persistSnapshot({...cachedSnapshot, androidBridge: next}, 'android_bridge');
  return getAndroidBridgeSettings();
}

export function rotateAndroidBridgeToken(): {token: string; settings: AndroidBridgeSettings} {
  const rawToken = `eilin_${crypto.randomBytes(24).toString('base64url')}`;
  const hash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
  const preview = `${rawToken.slice(0, 10)}...${rawToken.slice(-4)}`;

  persistSnapshot(
    {
      ...cachedSnapshot,
      androidTokenHash: hash,
      androidBridge: {
        ...cachedSnapshot.androidBridge,
        hasToken: true,
        tokenPreview: preview,
      },
    },
    'android_bridge',
  );
  return {token: rawToken, settings: getAndroidBridgeSettings()};
}

export function verifyAndroidBridgeToken(provided: string): boolean {
  const expectedHash = cachedSnapshot.androidTokenHash;
  if (!expectedHash || !provided) return false;
  const providedHash = crypto.createHash('sha256').update(provided.trim(), 'utf8').digest('hex');
  const a = Buffer.from(providedHash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function updateSiteSettings(partial: Partial<SiteSettings>): SiteSettings {
  const current = cachedSnapshot.settings;
  const introDurationMs =
    typeof partial.introDurationMs === 'number'
      ? Math.max(1600, Math.min(12000, Math.round(partial.introDurationMs)))
      : current.introDurationMs;
  const heroRotateMs =
    typeof partial.heroRotateMs === 'number'
      ? Math.max(3000, Math.min(20000, Math.round(partial.heroRotateMs)))
      : current.heroRotateMs;
  const syncIntervalMinutes =
    typeof partial.syncIntervalMinutes === 'number'
      ? Math.max(1, Math.min(60, Math.round(partial.syncIntervalMinutes)))
      : current.syncIntervalMinutes;

  const allowedPositions = ['top-right', 'top-left', 'bottom-right', 'bottom-left'] as const;
  const allowedSizes = ['sm', 'md', 'lg', 'xl'] as const;
  const allowedFrames = ['none', 'rounded', 'circle', 'glass', 'crimson'] as const;
  const allowedIntroEffects = [
    'cinema-zoom',
    'crimson-burst',
    'focus-reveal',
    'anamorphic-rise',
  ] as const;
  const allowedIntroTextEffects = [
    'word-cascade',
    'typewriter-cinema',
    'blur-emerge',
    'gold-shimmer',
    'split-curtain',
    'neon-pulse',
    'zoom-impact',
    'rise-dramatic',
    'letter-spread',
    'wave-drift',
    'cinema-gold-dust',
    'crimson-slice',
    'filmstrip-roll',
    'mirror-reflect',
    'ember-rise',
    'royal-stamp',
    'glitch-cinema',
    'spotlight-sweep',
  ] as const;
  const allowedTextEffects = [
    'slide-left',
    'slide-right',
    'unfold-horizontal',
    'blur-emerge',
    'glow-sweep',
    'rise-up',
    'drop-down',
    'zoom-reveal',
    'typewriter',
    'marquee-loop',
    'cinema-fade',
    'letter-spread',
    'filmstrip-slide',
    'neon-glow-pulse',
    'gold-sweep',
    'split-curtain',
    'ember-rise',
    'wave-float',
    'stamp-pop',
    'glass-shimmer',
  ] as const;
  const allowedTextModes = ['once', 'repeat', 'permanent'] as const;
  const allowedTextPos = ['left', 'right', 'bottom', 'top'] as const;
  const allowedTextBg = ['glass', 'crimson', 'transparent'] as const;
  const allowedTextSize = ['sm', 'md', 'lg'] as const;
  const allowedLetterSpacing = ['normal', 'wide', 'wider'] as const;
  const allowedFontWeight = ['semibold', 'bold', 'black'] as const;
  const allowedBorderStyle = ['none', 'subtle', 'crimson', 'gold'] as const;

  const rawLogoUrl = typeof partial.logoUrl === 'string' ? partial.logoUrl.trim() : '';
  const safeLogoUrl =
    rawLogoUrl && (rawLogoUrl.startsWith('/') || isSafeHttpUrl(rawLogoUrl))
      ? rawLogoUrl.slice(0, 500)
      : current.logoUrl || DEFAULT_LOGO_URL;

  const prevLt = current.logoText || DEFAULT_SITE_SETTINGS.logoText!;
  const inLt = partial.logoText;
  const rawColor = typeof inLt?.textColor === 'string' ? inLt.textColor.trim() : '';
  const safeTextColor = /^#[0-9a-fA-F]{3,8}$/.test(rawColor) ? rawColor : prevLt.textColor;
  const rawGlow = typeof inLt?.glowColor === 'string' ? inLt.glowColor.trim() : '';
  const safeGlowColor = /^#[0-9a-fA-F]{3,8}$/.test(rawGlow)
    ? rawGlow
    : prevLt.glowColor || '#FF1E2D';

  const nextLogoText = {
    enabled: typeof inLt?.enabled === 'boolean' ? inLt.enabled : prevLt.enabled,
    text: clampString(inLt?.text, 100, prevLt.text),
    effect:
      inLt?.effect && (allowedTextEffects as readonly string[]).includes(inLt.effect)
        ? inLt.effect
        : prevLt.effect,
    displayMode:
      inLt?.displayMode && (allowedTextModes as readonly string[]).includes(inLt.displayMode)
        ? inLt.displayMode
        : prevLt.displayMode,
    position:
      inLt?.position && (allowedTextPos as readonly string[]).includes(inLt.position)
        ? inLt.position
        : prevLt.position,
    durationSeconds:
      typeof inLt?.durationSeconds === 'number'
        ? Math.max(2, Math.min(30, Math.round(inLt.durationSeconds)))
        : prevLt.durationSeconds,
    intervalSeconds:
      typeof inLt?.intervalSeconds === 'number'
        ? Math.max(5, Math.min(120, Math.round(inLt.intervalSeconds)))
        : prevLt.intervalSeconds,
    textColor: safeTextColor,
    bgStyle:
      inLt?.bgStyle && (allowedTextBg as readonly string[]).includes(inLt.bgStyle)
        ? inLt.bgStyle
        : prevLt.bgStyle,
    fontSize:
      inLt?.fontSize && (allowedTextSize as readonly string[]).includes(inLt.fontSize)
        ? inLt.fontSize
        : prevLt.fontSize,
    glowColor: safeGlowColor,
    animationSpeed:
      typeof inLt?.animationSpeed === 'number'
        ? Math.max(0.4, Math.min(2.5, Number(inLt.animationSpeed.toFixed(2))))
        : prevLt.animationSpeed ?? 1,
    letterSpacing:
      inLt?.letterSpacing &&
      (allowedLetterSpacing as readonly string[]).includes(inLt.letterSpacing)
        ? inLt.letterSpacing
        : prevLt.letterSpacing || 'normal',
    fontWeight:
      inLt?.fontWeight && (allowedFontWeight as readonly string[]).includes(inLt.fontWeight)
        ? inLt.fontWeight
        : prevLt.fontWeight || 'bold',
    borderStyle:
      inLt?.borderStyle && (allowedBorderStyle as readonly string[]).includes(inLt.borderStyle)
        ? inLt.borderStyle
        : prevLt.borderStyle || 'crimson',
  };

  const nowTs = Date.now();
  const rawIntroGlow =
    typeof partial.introGlowColor === 'string' ? partial.introGlowColor.trim() : '';
  const safeIntroGlow = /^#[0-9a-fA-F]{3,8}$/.test(rawIntroGlow)
    ? rawIntroGlow
    : current.introGlowColor || '#FF1E2D';

  const nextSettings: SiteSettings = {
    siteName: clampString(partial.siteName, 80, current.siteName) || DEFAULT_SITE_SETTINGS.siteName,
    tagline: clampString(partial.tagline, 160, current.tagline),
    logoUrl: safeLogoUrl,
    introEnabled:
      typeof partial.introEnabled === 'boolean' ? partial.introEnabled : current.introEnabled,
    introDurationMs,
    introSubtitle:
      clampString(partial.introSubtitle, 140, current.introSubtitle) ||
      DEFAULT_SITE_SETTINGS.introSubtitle,
    introEffect:
      partial.introEffect && (allowedIntroEffects as readonly string[]).includes(partial.introEffect)
        ? partial.introEffect
        : current.introEffect || 'crimson-burst',
    introTextEffect:
      typeof partial.introTextEffect === 'string' &&
      (allowedIntroTextEffects as readonly string[]).includes(partial.introTextEffect)
        ? partial.introTextEffect
        : current.introTextEffect || 'word-cascade',
    introTitleEffect:
      typeof partial.introTitleEffect === 'string' &&
      (allowedIntroTextEffects as readonly string[]).includes(partial.introTitleEffect)
        ? partial.introTitleEffect
        : current.introTitleEffect || 'gold-shimmer',
    introGlowColor: safeIntroGlow,
    introTextSize:
      partial.introTextSize && (allowedTextSize as readonly string[]).includes(partial.introTextSize)
        ? partial.introTextSize
        : current.introTextSize || 'md',
    introShowFilmstrip:
      typeof partial.introShowFilmstrip === 'boolean'
        ? partial.introShowFilmstrip
        : current.introShowFilmstrip ?? true,
    introRibbonText:
      typeof partial.introRibbonText === 'string'
        ? clampString(partial.introRibbonText, 80, '')
        : current.introRibbonText ?? 'عمل أصلي · جودة 4K HDR',
    introShowRibbon:
      typeof partial.introShowRibbon === 'boolean'
        ? partial.introShowRibbon
        : current.introShowRibbon ?? true,
    introShowLogo:
      typeof partial.introShowLogo === 'boolean'
        ? partial.introShowLogo
        : current.introShowLogo ?? true,
    introLogoScale:
      typeof partial.introLogoScale === 'number' && Number.isFinite(partial.introLogoScale)
        ? Math.max(0.65, Math.min(1.45, Number(partial.introLogoScale.toFixed(2))))
        : current.introLogoScale ?? 1,
    introBgOverlayOpacity:
      typeof partial.introBgOverlayOpacity === 'number' &&
      Number.isFinite(partial.introBgOverlayOpacity)
        ? Math.max(0.2, Math.min(0.95, Number(partial.introBgOverlayOpacity.toFixed(2))))
        : current.introBgOverlayOpacity ?? 0.72,
    introVideoOpacity:
      typeof partial.introVideoOpacity === 'number' && Number.isFinite(partial.introVideoOpacity)
        ? Math.max(0.15, Math.min(1, Number(partial.introVideoOpacity.toFixed(2))))
        : current.introVideoOpacity ?? 0.72,
    introBackdropUrl: (() => {
      if (typeof partial.introBackdropUrl !== 'string') return current.introBackdropUrl ?? '';
      const raw = partial.introBackdropUrl.trim();
      if (!raw) return '';
      if (raw.startsWith('/') || isSafeHttpUrl(raw)) return raw.slice(0, 600);
      return current.introBackdropUrl ?? '';
    })(),
    introShowDivider:
      typeof partial.introShowDivider === 'boolean'
        ? partial.introShowDivider
        : current.introShowDivider ?? true,
    introShowSkipButton:
      typeof partial.introShowSkipButton === 'boolean'
        ? partial.introShowSkipButton
        : current.introShowSkipButton ?? false,
    introOncePerSession:
      typeof partial.introOncePerSession === 'boolean'
        ? partial.introOncePerSession
        : current.introOncePerSession ?? false,
    introVideoUrl: (() => {
      const raw = typeof partial.introVideoUrl === 'string' ? partial.introVideoUrl.trim() : '';
      if (!raw) return current.introVideoUrl || DEFAULT_INTRO_VIDEO_URL;
      if (raw.startsWith('/') || isSafeHttpUrl(raw)) return raw.slice(0, 600);
      return current.introVideoUrl || DEFAULT_INTRO_VIDEO_URL;
    })(),
    siteControls: (() => {
      const base = current.siteControls || DEFAULT_SITE_SETTINGS.siteControls!;
      const inc = partial.siteControls;
      if (!inc || typeof inc !== 'object') return base;
      const safeHex = (val: unknown, fb: string) =>
        typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim()) ? val.trim() : fb;
      return {
        showHero: typeof inc.showHero === 'boolean' ? inc.showHero : base.showHero ?? true,
        showContinueWatching:
          typeof inc.showContinueWatching === 'boolean'
            ? inc.showContinueWatching
            : base.showContinueWatching ?? true,
        showLatestEpisodes:
          typeof inc.showLatestEpisodes === 'boolean'
            ? inc.showLatestEpisodes
            : base.showLatestEpisodes ?? true,
        showAllSeries:
          typeof inc.showAllSeries === 'boolean' ? inc.showAllSeries : base.showAllSeries ?? true,
        showMovies: typeof inc.showMovies === 'boolean' ? inc.showMovies : base.showMovies ?? true,
        showCompletedSeries:
          typeof inc.showCompletedSeries === 'boolean'
            ? inc.showCompletedSeries
            : base.showCompletedSeries ?? true,
        showCustomSections:
          typeof inc.showCustomSections === 'boolean'
            ? inc.showCustomSections
            : base.showCustomSections ?? true,
        showFavoritesNav:
          typeof inc.showFavoritesNav === 'boolean'
            ? inc.showFavoritesNav
            : base.showFavoritesNav ?? true,
        showDownloadNav:
          typeof inc.showDownloadNav === 'boolean'
            ? inc.showDownloadNav
            : base.showDownloadNav ?? true,
        showSearchButton:
          typeof inc.showSearchButton === 'boolean'
            ? inc.showSearchButton
            : base.showSearchButton ?? true,
        showAccountButton:
          typeof inc.showAccountButton === 'boolean'
            ? inc.showAccountButton
            : base.showAccountButton ?? true,
        showTvClock:
          typeof inc.showTvClock === 'boolean' ? inc.showTvClock : base.showTvClock ?? true,
        announcementEnabled:
          typeof inc.announcementEnabled === 'boolean'
            ? inc.announcementEnabled
            : base.announcementEnabled ?? false,
        announcementText: clampString(inc.announcementText, 240, base.announcementText || ''),
        announcementBg:
          inc.announcementBg === 'gold' || inc.announcementBg === 'obsidian'
            ? inc.announcementBg
            : 'crimson',
        heroShowBadge:
          typeof inc.heroShowBadge === 'boolean' ? inc.heroShowBadge : base.heroShowBadge ?? true,
        heroShowDescription:
          typeof inc.heroShowDescription === 'boolean'
            ? inc.heroShowDescription
            : base.heroShowDescription ?? true,
        accentColor: safeHex(inc.accentColor, base.accentColor || '#FF1E2D'),
        goldColor: safeHex(inc.goldColor, base.goldColor || '#F5D393'),
        footerText: clampString(
          inc.footerText,
          180,
          base.footerText || 'جميع الحقوق محفوظة لمنصة ايلين',
        ),
        sectionTitles: {
          continueWatching: clampString(
            inc.sectionTitles?.continueWatching,
            60,
            base.sectionTitles?.continueWatching || 'تابع المشاهدة',
          ),
          latestEpisodes: clampString(
            inc.sectionTitles?.latestEpisodes,
            60,
            base.sectionTitles?.latestEpisodes || 'أحدث الحلقات',
          ),
          allSeries: clampString(
            inc.sectionTitles?.allSeries,
            60,
            base.sectionTitles?.allSeries || 'المسلسلات التركية',
          ),
          movies: clampString(
            inc.sectionTitles?.movies,
            60,
            base.sectionTitles?.movies || 'الأفلام المترجمة',
          ),
          completedSeries: clampString(
            inc.sectionTitles?.completedSeries,
            60,
            base.sectionTitles?.completedSeries || 'مسلسلات كاملة',
          ),
        },
        maintenanceMode:
          typeof inc.maintenanceMode === 'boolean'
            ? inc.maintenanceMode
            : base.maintenanceMode ?? false,
        maintenanceMessage: clampString(
          inc.maintenanceMessage,
          240,
          base.maintenanceMessage || 'المنصة تخضع لتحديث وتحسين شامل، سنعود خلال دقائق.',
        ),
        tvDefaultFocusGlow:
          typeof inc.tvDefaultFocusGlow === 'boolean'
            ? inc.tvDefaultFocusGlow
            : base.tvDefaultFocusGlow ?? true,
      };
    })(),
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
      partial.watermarkPosition &&
      (allowedPositions as readonly string[]).includes(partial.watermarkPosition)
        ? partial.watermarkPosition
        : current.watermarkPosition,
    playerLogoEffect:
      clampString(partial.playerLogoEffect, 64, current.playerLogoEffect || 'glow-crimson-pulse') ||
      'glow-crimson-pulse',
    playerLogoSpeed:
      typeof partial.playerLogoSpeed === 'number'
        ? Math.max(0.4, Math.min(2.5, Number(partial.playerLogoSpeed.toFixed(2))))
        : current.playerLogoSpeed ?? 1,
    playerLogoSize:
      partial.playerLogoSize && (allowedSizes as readonly string[]).includes(partial.playerLogoSize)
        ? partial.playerLogoSize
        : current.playerLogoSize || 'md',
    playerLogoOpacity:
      typeof partial.playerLogoOpacity === 'number'
        ? Math.max(0.25, Math.min(1, Number(partial.playerLogoOpacity.toFixed(2))))
        : current.playerLogoOpacity ?? 0.95,
    playerLogoFrame:
      partial.playerLogoFrame && (allowedFrames as readonly string[]).includes(partial.playerLogoFrame)
        ? partial.playerLogoFrame
        : current.playerLogoFrame || 'crimson',
    logoText: nextLogoText,
    syncIntervalMinutes,
    disabledServers: Array.isArray(partial.disabledServers)
      ? partial.disabledServers.map((s) => clampString(s, 40).toLowerCase()).filter(Boolean)
      : current.disabledServers,
    serverOrder:
      Array.isArray(partial.serverOrder) && partial.serverOrder.length > 0
        ? partial.serverOrder.map((s) => clampString(s, 40).toLowerCase()).filter(Boolean)
        : current.serverOrder,
    externalAppBanner: clampString(partial.externalAppBanner, 180, current.externalAppBanner),
    appDownloadUrl: (() => {
      if (typeof partial.appDownloadUrl !== 'string') {
        return current.appDownloadUrl || DEFAULT_APP_DOWNLOAD_URL;
      }
      const raw = partial.appDownloadUrl.trim();
      if (!raw) return DEFAULT_APP_DOWNLOAD_URL;
      if (isSafeHttpUrl(raw)) return raw.slice(0, 500);
      return current.appDownloadUrl || DEFAULT_APP_DOWNLOAD_URL;
    })(),
    configUpdatedAt: nowTs,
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

export function upsertExternalSource(
  input: Partial<ExternalSourceConfig>,
): ExternalSourceConfig {
  const baseUrl = clampString(input.baseUrl, 500);
  if (!isSafeHttpUrl(baseUrl)) {
    throw new Error('رابط المصدر الخارجي غير صالح أو غير مسموح');
  }
  const normalizedBase = new URL(baseUrl).origin;
  const id =
    clampString(input.id, 80).replace(/[^a-zA-Z0-9_-]/g, '') ||
    `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const existing = cachedSnapshot.externalSources.find((s) => s.id === id);

  const cleanSections: ExternalSourceSection[] = Array.isArray(input.sections)
    ? input.sections
        .filter((sec) => sec && isSafeHttpUrl(sec.url))
        .slice(0, 30)
        .map((sec, idx) => ({
          id:
            clampString(sec.id, 80).replace(/[^a-zA-Z0-9_-]/g, '') ||
            `sec_${idx + 1}_${Date.now().toString(36)}`,
          title: clampString(sec.title, 120) || `قسم ${idx + 1}`,
          url: clampString(sec.url, 600),
          targetType:
            sec.targetType === 'latest' ||
            sec.targetType === 'series' ||
            sec.targetType === 'movies'
              ? sec.targetType
              : 'section',
          enabled: typeof sec.enabled === 'boolean' ? sec.enabled : true,
          previewCount: typeof sec.previewCount === 'number' ? sec.previewCount : undefined,
        }))
    : existing?.sections || [];

  const now = Date.now();
  const entry: ExternalSourceConfig = {
    id,
    name: clampString(input.name, 100) || new URL(normalizedBase).hostname,
    baseUrl: normalizedBase,
    enabled: typeof input.enabled === 'boolean' ? input.enabled : true,
    autoSync: typeof input.autoSync === 'boolean' ? input.autoSync : true,
    sections: cleanSections,
    lastSyncedAt: existing?.lastSyncedAt,
    lastImportedCount: existing?.lastImportedCount,
    lastSkippedDuplicates: existing?.lastSkippedDuplicates,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  const nextSources = [
    entry,
    ...cachedSnapshot.externalSources.filter((s) => s.id !== id),
  ].slice(0, 25);
  persistSnapshot({...cachedSnapshot, externalSources: nextSources}, 'sources');
  return entry;
}

export function updateExternalSourceSyncStats(
  id: string,
  stats: {importedCount: number; skippedDuplicates: number},
) {
  let changed = false;
  const next = cachedSnapshot.externalSources.map((src) => {
    if (src.id !== id) return src;
    changed = true;
    return {
      ...src,
      lastSyncedAt: Date.now(),
      lastImportedCount: stats.importedCount,
      lastSkippedDuplicates: stats.skippedDuplicates,
    };
  });
  if (changed) {
    cachedSnapshot = {...cachedSnapshot, externalSources: next, updatedAt: Date.now()};
    try {
      ensureDataDir();
      const tmpPath = `${STORE_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(cachedSnapshot, null, 2), {
        encoding: 'utf8',
        mode: 0o600,
      });
      fs.renameSync(tmpPath, STORE_PATH);
    } catch {
      // Non-fatal stats write
    }
  }
}

export function deleteExternalSource(id: string): ExternalSourceConfig[] {
  const next = cachedSnapshot.externalSources.filter((s) => s.id !== id);
  persistSnapshot({...cachedSnapshot, externalSources: next}, 'sources');
  return next;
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
    poster:
      isSafeHttpUrl(item.poster) || item.poster.startsWith('/')
        ? clampString(item.poster, 600)
        : '',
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

export function hydrateFromCloudDatabase(payload: {
  settings?: Partial<SiteSettings>;
  androidBridge?: Partial<AndroidBridgeSettings>;
  curatedOverrides?: MediaItem[];
  customMedia?: Partial<CustomMediaEntry>[];
  externalSources?: Partial<ExternalSourceConfig>[];
  hiddenUrls?: string[];
}): {appliedSections: string[]; revision: number} {
  const start = Date.now();
  const appliedSections: string[] = [];

  if (payload.settings && typeof payload.settings === 'object') {
    updateSiteSettings(payload.settings);
    appliedSections.push('settings');
  }
  if (payload.androidBridge && typeof payload.androidBridge === 'object') {
    updateAndroidBridgeSettings(payload.androidBridge);
    appliedSections.push('androidBridge');
  }

  let nextSnap = {...cachedSnapshot};
  let touchedDirect = false;

  if (Array.isArray(payload.curatedOverrides)) {
    const cleanCurated: MediaItem[] = [];
    for (const item of payload.curatedOverrides.slice(0, 24)) {
      const safeUrl = clampString(item?.url, 600);
      if (!safeUrl || (!isSafeHttpUrl(safeUrl) && !safeUrl.startsWith('eilin://'))) continue;
      cleanCurated.push({
        id: clampString(item.id, 180) || Buffer.from(safeUrl).toString('base64url'),
        title: clampString(item.title, 260) || 'عمل مميز',
        url: safeUrl,
        poster:
          isSafeHttpUrl(item.poster) || (item.poster || '').startsWith('/')
            ? clampString(item.poster, 600)
            : '',
        ...(item.widePoster && (isSafeHttpUrl(item.widePoster) || item.widePoster.startsWith('/'))
          ? {widePoster: clampString(item.widePoster, 600)}
          : {}),
        type: item.type === 'movie' || item.type === 'series' ? item.type : 'episode',
        ...(item.episodeNumber ? {episodeNumber: clampString(item.episodeNumber, 32)} : {}),
        badge: clampString(item.badge, 64) || 'مختارات الإدارة',
        pickReason: 'daily',
      });
    }
    nextSnap.curatedOverrides = cleanCurated;
    appliedSections.push(`curated(${cleanCurated.length})`);
    touchedDirect = true;
  }

  if (Array.isArray(payload.hiddenUrls)) {
    const cleanHidden = [
      ...new Set(
        payload.hiddenUrls
          .map((u) => clampString(u, 600))
          .filter((u) => isSafeHttpUrl(u) || u.startsWith('eilin://')),
      ),
    ].slice(0, 500);
    nextSnap.hiddenUrls = cleanHidden;
    appliedSections.push(`hidden(${cleanHidden.length})`);
    touchedDirect = true;
  }

  if (Array.isArray(payload.customMedia)) {
    const cleanCustom: CustomMediaEntry[] = [];
    for (const raw of payload.customMedia.slice(0, 120)) {
      if (!raw || typeof raw !== 'object') continue;
      const id = clampString(raw.id, 100).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!id) continue;
      const type = raw.type === 'movie' || raw.type === 'series' ? raw.type : 'episode';
      cleanCustom.push({
        id,
        title: clampString(raw.title, 260) || 'عمل حصري',
        type,
        poster:
          raw.poster && (isSafeHttpUrl(raw.poster) || raw.poster.startsWith('/'))
            ? clampString(raw.poster, 600)
            : '/assets/splash-backdrop-4k.jpg',
        widePoster:
          raw.widePoster && (isSafeHttpUrl(raw.widePoster) || raw.widePoster.startsWith('/'))
            ? clampString(raw.widePoster, 600)
            : undefined,
        story: clampString(raw.story, 2000),
        cast: Array.isArray(raw.cast)
          ? raw.cast.map((c) => clampString(c, 80)).filter(Boolean).slice(0, 20)
          : [],
        badge: clampString(raw.badge, 64) || 'حصري على ايلين',
        featured: Boolean(raw.featured),
        servers: Array.isArray(raw.servers)
          ? raw.servers
              .filter((s) => s && isSafeHttpUrl(s.url))
              .slice(0, 20)
              .map((s, idx) => ({
                name: clampString(s.name, 40) || `eilin-srv-${idx + 1}`,
                label: clampString(s.label, 80) || `سيرفر ${idx + 1}`,
                url: clampString(s.url, 1200),
                mode: (s.mode === 'mp4' || s.mode === 'iframe' ? s.mode : 'hls') as
                  | 'hls'
                  | 'mp4'
                  | 'iframe',
                quality: clampString(s.quality, 40) || 'Full HD',
              }))
          : [],
        episodes: Array.isArray(raw.episodes)
          ? raw.episodes
              .filter((ep) => ep && clampString(ep.title, 200))
              .slice(0, 120)
              .map((ep, idx) => ({
                id:
                  clampString(ep.id, 100).replace(/[^a-zA-Z0-9_-]/g, '') ||
                  `ep_${idx + 1}`,
                title: clampString(ep.title, 240),
                episodeNumber: clampString(ep.episodeNumber, 24) || String(idx + 1),
                poster:
                  ep.poster && (isSafeHttpUrl(ep.poster) || ep.poster.startsWith('/'))
                    ? clampString(ep.poster, 600)
                    : undefined,
                servers: Array.isArray(ep.servers)
                  ? ep.servers
                      .filter((s) => s && isSafeHttpUrl(s.url))
                      .slice(0, 12)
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
          : [],
        createdAt: Number(raw.createdAt) || Date.now(),
        updatedAt: Number(raw.updatedAt) || Date.now(),
      });
    }
    nextSnap.customMedia = cleanCustom;
    appliedSections.push(`customMedia(${cleanCustom.length})`);
    touchedDirect = true;
  }

  if (Array.isArray(payload.externalSources)) {
    const cleanSources: ExternalSourceConfig[] = [];
    for (const raw of payload.externalSources.slice(0, 25)) {
      if (!raw || !isSafeHttpUrl(raw.baseUrl)) continue;
      const id = clampString(raw.id, 80).replace(/[^a-zA-Z0-9_-]/g, '');
      if (!id) continue;
      const normalizedBase = new URL(raw.baseUrl!).origin;
      cleanSources.push({
        id,
        name: clampString(raw.name, 100) || new URL(normalizedBase).hostname,
        baseUrl: normalizedBase,
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
        autoSync: typeof raw.autoSync === 'boolean' ? raw.autoSync : true,
        sections: Array.isArray(raw.sections)
          ? raw.sections
              .filter((sec) => sec && isSafeHttpUrl(sec.url))
              .slice(0, 30)
              .map((sec, idx) => ({
                id:
                  clampString(sec.id, 80).replace(/[^a-zA-Z0-9_-]/g, '') ||
                  `sec_${idx + 1}`,
                title: clampString(sec.title, 120) || `قسم ${idx + 1}`,
                url: clampString(sec.url, 600),
                targetType:
                  sec.targetType === 'latest' ||
                  sec.targetType === 'series' ||
                  sec.targetType === 'movies'
                    ? sec.targetType
                    : 'section',
                enabled: typeof sec.enabled === 'boolean' ? sec.enabled : true,
                previewCount: typeof sec.previewCount === 'number' ? sec.previewCount : undefined,
              }))
          : [],
        lastSyncedAt: Number(raw.lastSyncedAt) || undefined,
        lastImportedCount: typeof raw.lastImportedCount === 'number' ? raw.lastImportedCount : undefined,
        lastSkippedDuplicates:
          typeof raw.lastSkippedDuplicates === 'number' ? raw.lastSkippedDuplicates : undefined,
        createdAt: Number(raw.createdAt) || Date.now(),
        updatedAt: Number(raw.updatedAt) || Date.now(),
      });
    }
    nextSnap.externalSources = cleanSources;
    appliedSections.push(`sources(${cleanSources.length})`);
    touchedDirect = true;
  }

  if (touchedDirect) {
    // Keep secrets and disk-stored keys untouched
    nextSnap = {
      ...cachedSnapshot,
      curatedOverrides: nextSnap.curatedOverrides,
      hiddenUrls: nextSnap.hiddenUrls,
      customMedia: nextSnap.customMedia,
      externalSources: nextSnap.externalSources,
    };
    persistSnapshot(nextSnap, 'sync');
  }

  const dur = Date.now() - start;
  recordAutomationRun(
    'firestore_sync',
    'ok',
    appliedSections.length > 0
      ? `تمت المزامنة الحية من Firestore: ${appliedSections.join(' · ')}`
      : 'تم التحقق من مطابقة Firestore مع السيرفر',
    dur,
    60,
  );
  return {appliedSections, revision: platformRevision};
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
