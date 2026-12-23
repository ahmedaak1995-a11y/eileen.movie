import {useCallback, useEffect, useRef, useState} from 'react';
import {onAuthStateChanged, type User} from 'firebase/auth';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Globe,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Sliders,
  Trash2,
} from 'lucide-react';
import type {
  AdminSnapshot,
  AndroidBridgeSettings,
  AutomationJobId,
  AutomationJobStatus,
  AutomationLogEntry,
  CustomEpisodeEntry,
  CustomMediaEntry,
  CustomServerEntry,
  ExternalSourceConfig,
  ExternalSourceSection,
  IntroEffect,
  IntroTextEffect,
  LogoTextConfig,
  LogoTextEffectId,
  MediaItem,
  MediaType,
  PlayerLogoFrame,
  PlayerLogoSize,
  ResolvedStream,
  SiteSettings,
  WatchServer,
  WatermarkPosition,
} from '../types.ts';
import {ApiDocsView} from './ApiDocsView.tsx';
import {CinematicIntro} from './CinematicIntro.tsx';
import {DatabaseAutomationTab} from './DatabaseAutomationTab.tsx';
import {PlayerWatermark} from './PlayerWatermark.tsx';
import {
  DEFAULT_APP_DOWNLOAD_URL,
  DEFAULT_INTRO_VIDEO_URL,
  EILIN_LOGO_URL,
} from '../lib/branding.ts';
import {auth, signInWithGoogle, signOutAccount} from '../lib/firebase.ts';
import {
  ADMIN_EMAIL,
  appendAutomationLogInCloud,
  deleteCustomMediaInCloud,
  deleteExternalSourceInCloud,
  isVerifiedAdminUser,
  pinCuratedPickInCloud,
  removeCuratedPickInCloud,
  saveAndroidBridgeConfigInCloud,
  saveCustomMediaInCloud,
  saveExternalSourceInCloud,
  saveSiteConfigInCloud,
  setHiddenItemInCloud,
  subscribeAndroidBridgeConfig,
  subscribeAutomationLogs,
  subscribeCuratedPicks,
  subscribeCustomMedia,
  subscribeExternalSources,
  subscribeHiddenItems,
  subscribeSiteConfig,
} from '../lib/cloudStore.ts';
import {
  EFFECT_CATEGORY_LABELS,
  INTRO_TEXT_EFFECTS,
  LOGO_TEXT_EFFECTS,
  PLAYER_LOGO_EFFECTS,
  type LogoEffectCategory,
} from '../lib/playerEffects.ts';

interface AdminDashboardProps {
  onExitAdmin: () => void;
  onSettingsUpdated?: (settings: SiteSettings) => void;
  onCatalogMutated?: () => void;
}

type AdminTab =
  | 'overview'
  | 'database'
  | 'settings'
  | 'catalog'
  | 'sources'
  | 'servers'
  | 'android'
  | 'integration'
  | 'security';

interface AutomationOverview {
  jobs: AutomationJobStatus[];
  logs: AutomationLogEntry[];
  revision?: number;
  liveAndroidClients?: number;
}

interface DashboardResponse {
  ok: boolean;
  snapshot: AdminSnapshot;
  catalogSummary: {
    featuredCount: number;
    latestCount: number;
    moviesCount: number;
    seriesCount: number;
    completedCount: number;
    fetchedAt: number;
    dailyDate: string;
  };
  automation?: AutomationOverview;
  system: {
    apiKeyProtected: boolean;
    permanentApiKeyMeta?: {
      preview: string;
      createdAt: number;
      source: string;
    };
    liveAndroidClients?: number;
    platformRevision?: number;
    cacheEntries: number;
    upstreamSource: string;
    nodeVersion: string;
  };
}

const SERVER_LABELS: Record<string, string> = {
  'arab hd': 'Arab HD · بث مباشر HLS',
  estream: 'estream · فائق السرعة',
  express: 'Express · مباشر MP4',
  'red hd': 'Red HD · جودة عالية',
  box: 'Box HD · سيرفر إضافي',
  now: 'Extream · سيرفر إضافي',
  'pro hd': 'Pro HD · سيرفر إضافي',
  ok: 'OK.ru · مباشر / محمي',
  dailymotion: 'Dailymotion · محمي',
  facebook: 'Videas · مشغل سريع',
  pro: 'Pro · سيرفر بديل',
  youtube: 'YouTube · مشغل',
};

export function AdminDashboard({
  onExitAdmin,
  onSettingsUpdated,
  onCatalogMutated,
}: AdminDashboardProps) {
  const [sessionLoading, setSessionLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [adminUser, setAdminUser] = useState<string>('');

  // Login / Setup Form
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Dashboard Data
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [dashLoading, setDashLoading] = useState(false);
  const [toast, setToast] = useState<{kind: 'ok' | 'err'; text: string} | null>(null);

  // Editable Settings State
  const [settingsDraft, setSettingsDraft] = useState<SiteSettings | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [effectCategoryFilter, setEffectCategoryFilter] = useState<'all' | LogoEffectCategory>('all');
  const [effectSearch, setEffectSearch] = useState('');
  const [previewIntroOpen, setPreviewIntroOpen] = useState(false);

  // Curated Pin Form
  const [curatedTitle, setCuratedTitle] = useState('');
  const [curatedUrl, setCuratedUrl] = useState('');
  const [curatedPoster, setCuratedPoster] = useState('');
  const [curatedType, setCuratedType] = useState<MediaType>('series');
  const [curatedBadge, setCuratedBadge] = useState('مختارات الإدارة');

  // Hide URL Form
  const [hideUrlInput, setHideUrlInput] = useState('');

  // Custom Media Form
  const [customTitle, setCustomTitle] = useState('');
  const [customType, setCustomType] = useState<MediaType>('movie');
  const [customPoster, setCustomPoster] = useState('');
  const [customWidePoster, setCustomWidePoster] = useState('');
  const [customStory, setCustomStory] = useState('');
  const [customCast, setCustomCast] = useState('');
  const [customBadge, setCustomBadge] = useState('حصري على ايلين');
  const [customFeatured, setCustomFeatured] = useState(true);
  const [customServerLabel, setCustomServerLabel] = useState('سيرفر أيلين 4K');
  const [customServerUrl, setCustomServerUrl] = useState('');
  const [customServerMode, setCustomServerMode] = useState<'hls' | 'mp4' | 'iframe'>('hls');
  const [customEpTitle, setCustomEpTitle] = useState('الحلقة 1');

  // Server Probe Tool
  const [probeUrl, setProbeUrl] = useState('');
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<{
    title: string;
    rawServers: WatchServer[];
    resolvedStreams: ResolvedStream[];
  } | null>(null);

  // Security / Password Change Form
  const [currentPassInput, setCurrentPassInput] = useState('');
  const [newUserInput, setNewUserInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');

  // External Sources State
  const [sourceInspectUrl, setSourceInspectUrl] = useState('');
  const [inspectingSource, setInspectingSource] = useState(false);
  const [inspectedSource, setInspectedSource] = useState<{
    name: string;
    baseUrl: string;
    sections: ExternalSourceSection[];
    previewItems: MediaItem[];
  } | null>(null);
  const [savingSource, setSavingSource] = useState(false);

  // Android Silent Bridge & Permanent Immutable X-API-Key State
  const [androidDraft, setAndroidDraft] = useState<AndroidBridgeSettings | null>(null);
  const [savingAndroid, setSavingAndroid] = useState(false);
  const [permanentKey, setPermanentKey] = useState<string>('');
  const [permanentKeyMeta, setPermanentKeyMeta] = useState<{
    preview: string;
    createdAt: number;
    source: string;
  } | null>(null);
  const [permanentKeyVisible, setPermanentKeyVisible] = useState(false);
  const [keyCopied, setKeyCopied] = useState(false);
  const [liveClients, setLiveClients] = useState(0);
  const [platformRevision, setPlatformRevision] = useState(1);
  const [pushingLive, setPushingLive] = useState(false);
  const [androidTestPreview, setAndroidTestPreview] = useState<{
    revision: number;
    latestCount: number;
    moviesCount: number;
    seriesCount: number;
    customSectionsCount: number;
  } | null>(null);
  const [testingAndroidSync, setTestingAndroidSync] = useState(false);

  // Real Firestore Database & Automation Engine State
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const [automationJobs, setAutomationJobs] = useState<AutomationJobStatus[]>([]);
  const [automationLogs, setAutomationLogs] = useState<AutomationLogEntry[]>([]);
  const [cloudLogs, setCloudLogs] = useState<AutomationLogEntry[]>([]);
  const [sseConnected, setSseConnected] = useState(false);
  const [runningJobId, setRunningJobId] = useState<string | null>(null);
  const [syncingDb, setSyncingDb] = useState(false);
  const [cloudCounts, setCloudCounts] = useState({
    curated: 0,
    customMedia: 0,
    externalSources: 0,
    hiddenItems: 0,
    cloudLogs: 0,
    hasSiteConfig: false,
    hasAndroidConfig: false,
  });
  const cloudSnapshotRef = useRef<{
    settings?: Partial<SiteSettings>;
    androidBridge?: Partial<AndroidBridgeSettings>;
    curatedOverrides?: MediaItem[];
    customMedia?: CustomMediaEntry[];
    externalSources?: ExternalSourceConfig[];
    hiddenUrls?: string[];
  }>({});
  const hydratedDigestRef = useRef<string>('');
  const isCloudAdmin = isVerifiedAdminUser(cloudUser);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({kind, text});
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashLoading(true);
    try {
      const [res, keyRes] = await Promise.all([
        fetch('/api/admin/dashboard', {credentials: 'include'}),
        fetch('/api/admin/permanent-key', {credentials: 'include'}).catch(() => null),
      ]);
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = (await res.json()) as DashboardResponse;
      if (data.ok) {
        setDashboard(data);
        setSettingsDraft(data.snapshot.settings);
        setAndroidDraft(data.snapshot.androidBridge);
        if (data.automation) {
          setAutomationJobs(data.automation.jobs || []);
          setAutomationLogs(data.automation.logs || []);
        }
        if (data.system.permanentApiKeyMeta) {
          setPermanentKeyMeta(data.system.permanentApiKeyMeta);
        }
        if (typeof data.system.liveAndroidClients === 'number') {
          setLiveClients(data.system.liveAndroidClients);
        }
        if (typeof data.system.platformRevision === 'number') {
          setPlatformRevision(data.system.platformRevision);
        }
      }
      if (keyRes && keyRes.ok) {
        const keyData = await keyRes.json();
        if (keyData?.ok && keyData.apiKey) {
          setPermanentKey(String(keyData.apiKey));
          setPermanentKeyMeta({
            preview: keyData.preview || '',
            createdAt: Number(keyData.createdAt) || 0,
            source: keyData.source || 'generated',
          });
          if (typeof keyData.liveAndroidClients === 'number') {
            setLiveClients(keyData.liveAndroidClients);
          }
          if (typeof keyData.revision === 'number') {
            setPlatformRevision(keyData.revision);
          }
        }
      }
    } catch {
      showToast('err', 'تعذر تحميل بيانات لوحة التحكم');
    } finally {
      setDashLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/session', {credentials: 'include'})
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setAuthenticated(Boolean(data.authenticated));
        setNeedsSetup(Boolean(data.needsSetup));
        if (data.username) {
          setAdminUser(data.username);
          setNewUserInput(data.username);
        }
        if (data.authenticated) {
          void loadDashboard();
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setSessionLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  // Listen to Firebase Auth state for verified admin cloud access
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
    });
    return () => unsub();
  }, []);

  // Real-time SSE stream from Express automation engine
  useEffect(() => {
    if (!authenticated) {
      setSseConnected(false);
      return;
    }
    const es = new EventSource('/api/admin/live-events', {withCredentials: true});
    const applyOverview = (raw: string) => {
      try {
        const data = JSON.parse(raw) as AutomationOverview;
        if (Array.isArray(data.jobs)) setAutomationJobs(data.jobs);
        if (Array.isArray(data.logs)) setAutomationLogs(data.logs);
        if (typeof data.revision === 'number') setPlatformRevision(data.revision);
        if (typeof data.liveAndroidClients === 'number') {
          setLiveClients(data.liveAndroidClients);
        }
      } catch {
        // Ignore malformed event frame
      }
    };
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);
    es.addEventListener('snapshot', (e) => applyOverview((e as MessageEvent).data));
    es.addEventListener('automation', (e) => applyOverview((e as MessageEvent).data));
    es.addEventListener('revision', (e) => {
      try {
        const data = JSON.parse((e as MessageEvent).data) as {
          revision?: number;
          liveAndroidClients?: number;
        };
        if (typeof data.revision === 'number') setPlatformRevision(data.revision);
        if (typeof data.liveAndroidClients === 'number') {
          setLiveClients(data.liveAndroidClients);
        }
      } catch {
        // Ignore malformed event frame
      }
    });
    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [authenticated]);

  // Read-only real-time Firestore listeners (never write back inside onSnapshot)
  useEffect(() => {
    if (!authenticated || !cloudUser || !isVerifiedAdminUser(cloudUser)) {
      return;
    }
    const unsubs: Array<() => void> = [];
    const safeErr = (err: unknown) => {
      const msg = err instanceof Error ? err.message : 'تعذر الاتصال بقاعدة بيانات Firestore';
      setCloudSyncError(msg);
    };

    unsubs.push(
      subscribeSiteConfig((cfg) => {
        setCloudSyncError(null);
        cloudSnapshotRef.current.settings = cfg;
        setCloudCounts((prev) => ({...prev, hasSiteConfig: true}));
      }, safeErr),
    );
    unsubs.push(
      subscribeAndroidBridgeConfig(
        cloudUser,
        (cfg) => {
          cloudSnapshotRef.current.androidBridge = cfg;
          setCloudCounts((prev) => ({...prev, hasAndroidConfig: true}));
        },
        safeErr,
      ),
    );
    unsubs.push(
      subscribeCuratedPicks((items) => {
        cloudSnapshotRef.current.curatedOverrides = items;
        setCloudCounts((prev) => ({...prev, curated: items.length}));
      }, safeErr),
    );
    unsubs.push(
      subscribeCustomMedia((items) => {
        cloudSnapshotRef.current.customMedia = items;
        setCloudCounts((prev) => ({...prev, customMedia: items.length}));
      }, safeErr),
    );
    unsubs.push(
      subscribeExternalSources(
        cloudUser,
        (items) => {
          cloudSnapshotRef.current.externalSources = items;
          setCloudCounts((prev) => ({...prev, externalSources: items.length}));
        },
        safeErr,
      ),
    );
    unsubs.push(
      subscribeHiddenItems((urls) => {
        cloudSnapshotRef.current.hiddenUrls = urls;
        setCloudCounts((prev) => ({...prev, hiddenItems: urls.length}));
      }, safeErr),
    );
    unsubs.push(
      subscribeAutomationLogs(
        cloudUser,
        (logs) => {
          setCloudLogs(logs);
          setCloudCounts((prev) => ({...prev, cloudLogs: logs.length}));
        },
        safeErr,
      ),
    );

    return () => {
      for (const fn of unsubs) fn();
    };
  }, [authenticated, cloudUser]);

  // Safely auto-hydrate server cache when real non-empty Firestore records change (debounced, no write-back)
  useEffect(() => {
    if (!authenticated || !cloudUser || !isVerifiedAdminUser(cloudUser)) return;
    const hasAnyRealData =
      cloudCounts.hasSiteConfig ||
      cloudCounts.hasAndroidConfig ||
      cloudCounts.curated > 0 ||
      cloudCounts.customMedia > 0 ||
      cloudCounts.externalSources > 0 ||
      cloudCounts.hiddenItems > 0;
    if (!hasAnyRealData) return;

    const timer = window.setTimeout(() => {
      const snap = cloudSnapshotRef.current;
      const safePayload: typeof snap = {};
      if (snap.settings) safePayload.settings = snap.settings;
      if (snap.androidBridge) safePayload.androidBridge = snap.androidBridge;
      if (Array.isArray(snap.curatedOverrides) && snap.curatedOverrides.length > 0) {
        safePayload.curatedOverrides = snap.curatedOverrides;
      }
      if (Array.isArray(snap.customMedia) && snap.customMedia.length > 0) {
        safePayload.customMedia = snap.customMedia;
      }
      if (Array.isArray(snap.externalSources) && snap.externalSources.length > 0) {
        safePayload.externalSources = snap.externalSources;
      }
      if (Array.isArray(snap.hiddenUrls) && snap.hiddenUrls.length > 0) {
        safePayload.hiddenUrls = snap.hiddenUrls;
      }
      const digest = JSON.stringify(safePayload);
      if (digest === '{}' || digest === hydratedDigestRef.current) return;
      hydratedDigestRef.current = digest;

      fetch('/api/admin/database/hydrate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: digest,
      })
        .then((r) => r.json())
        .then((data) => {
          if (data?.ok) {
            if (data.automation) {
              setAutomationJobs(data.automation.jobs || []);
              setAutomationLogs(data.automation.logs || []);
            }
            if (typeof data.revision === 'number') setPlatformRevision(data.revision);
            if (data.snapshot?.settings) onSettingsUpdated?.(data.snapshot.settings);
          }
        })
        .catch(() => {
          hydratedDigestRef.current = '';
        });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [authenticated, cloudUser, cloudCounts, onSettingsUpdated]);

  const handleSignInGoogleCloud = async () => {
    try {
      const user = await signInWithGoogle();
      if (!user) return;
      if (isVerifiedAdminUser(user)) {
        showToast('ok', 'تم ربط حساب الإدارة السحابي بقاعدة بيانات Firestore');
      } else {
        showToast('err', `هذا الحساب غير مخوّل للإدارة — استخدم ${ADMIN_EMAIL}`);
      }
    } catch {
      showToast('err', 'تعذر تسجيل الدخول بحساب Google');
    }
  };

  const handleSignOutGoogleCloud = async () => {
    await signOutAccount().catch(() => {});
    cloudSnapshotRef.current = {};
    hydratedDigestRef.current = '';
    setCloudLogs([]);
    setCloudCounts({
      curated: 0,
      customMedia: 0,
      externalSources: 0,
      hiddenItems: 0,
      cloudLogs: 0,
      hasSiteConfig: false,
      hasAndroidConfig: false,
    });
    showToast('ok', 'تم فصل الربط السحابي عن هذه الجلسة');
  };

  const handleRunAutomationJob = async (jobId: AutomationJobId | 'all') => {
    setRunningJobId(jobId);
    const start = Date.now();
    try {
      const res = await fetch('/api/admin/automation/run', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({jobId}),
      });
      const data = await res.json();
      if (data.ok) {
        if (Array.isArray(data.jobs)) setAutomationJobs(data.jobs);
        if (Array.isArray(data.logs)) setAutomationLogs(data.logs);
        if (typeof data.revision === 'number') setPlatformRevision(data.revision);
        if (typeof data.liveAndroidClients === 'number') setLiveClients(data.liveAndroidClients);
        showToast(
          'ok',
          jobId === 'all'
            ? 'تم تشغيل وتحديث جميع السيرفرات والسيكربتات بنجاح'
            : 'تم تحديث السيكربت المطلوب بنجاح',
        );
        if (cloudUser && isVerifiedAdminUser(cloudUser)) {
          void appendAutomationLogInCloud(cloudUser, {
            jobId: jobId === 'all' ? 'upstream_sync' : jobId,
            status: 'ok',
            summary:
              jobId === 'all'
                ? 'تشغيل دورة تحديث شاملة لجميع السيرفرات والسيكربتات'
                : `تشغيل يدوي لسيكربت ${jobId}`,
            durationMs: Date.now() - start,
          }).catch(() => {});
        }
        onCatalogMutated?.();
      } else {
        showToast('err', data.error || 'تعذر تشغيل التحديث التلقائي');
      }
    } catch {
      showToast('err', 'تعذر الاتصال بمحرك الأتمتة');
    } finally {
      setRunningJobId(null);
    }
  };

  const handlePushLocalToFirestore = async () => {
    if (!cloudUser || !isVerifiedAdminUser(cloudUser) || !dashboard) {
      showToast('err', 'اربط حساب الإدارة السحابي أولاً');
      return;
    }
    setSyncingDb(true);
    const start = Date.now();
    try {
      const snap = dashboard.snapshot;
      await saveSiteConfigInCloud(cloudUser, snap.settings);
      await saveAndroidBridgeConfigInCloud(cloudUser, snap.androidBridge);
      for (const item of snap.curatedOverrides.slice(0, 24)) {
        await pinCuratedPickInCloud(cloudUser, item);
      }
      for (const entry of snap.customMedia.slice(0, 100)) {
        await saveCustomMediaInCloud(cloudUser, entry);
      }
      for (const src of snap.externalSources.slice(0, 25)) {
        await saveExternalSourceInCloud(cloudUser, src);
      }
      for (const url of snap.hiddenUrls.slice(0, 200)) {
        await setHiddenItemInCloud(cloudUser, url, true);
      }
      await appendAutomationLogInCloud(cloudUser, {
        jobId: 'firestore_sync',
        status: 'ok',
        summary: `رفع نسخة كاملة إلى Firestore (${snap.curatedOverrides.length} مختار · ${snap.customMedia.length} حصري · ${snap.externalSources.length} مصدر)`,
        durationMs: Date.now() - start,
      });
      showToast('ok', 'تم رفع ومزامنة كافة بيانات المنصة مع قاعدة Firestore الحقيقية');
    } catch {
      showToast('err', 'حدث خطأ أثناء رفع البيانات إلى Firestore');
    } finally {
      setSyncingDb(false);
    }
  };

  const handleHydrateServerFromFirestore = async () => {
    if (!cloudUser || !isVerifiedAdminUser(cloudUser)) {
      showToast('err', 'اربط حساب الإدارة السحابي أولاً');
      return;
    }
    const payload = cloudSnapshotRef.current;
    const digest = JSON.stringify(payload);
    if (digest === '{}') {
      showToast('err', 'لا توجد بيانات محفوظة في Firestore بعد — اضغط رفع البيانات أولاً');
      return;
    }
    setSyncingDb(true);
    const start = Date.now();
    try {
      const res = await fetch('/api/admin/database/hydrate', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) {
        hydratedDigestRef.current = digest;
        if (data.automation) {
          setAutomationJobs(data.automation.jobs || []);
          setAutomationLogs(data.automation.logs || []);
        }
        if (typeof data.revision === 'number') setPlatformRevision(data.revision);
        await loadDashboard();
        onCatalogMutated?.();
        if (data.snapshot?.settings) onSettingsUpdated?.(data.snapshot.settings);
        void appendAutomationLogInCloud(cloudUser, {
          jobId: 'firestore_sync',
          status: 'ok',
          summary: `تحديث الخادم وبوابة API v3.0.0 من Firestore (#${data.revision})`,
          durationMs: Date.now() - start,
        }).catch(() => {});
        showToast('ok', 'تم تحديث الخادم وبث البيانات الجديدة لجميع الأجهزة من Firestore');
      } else {
        showToast('err', data.error || 'تعذر تحديث الخادم من القاعدة');
      }
    } catch {
      showToast('err', 'تعذر الاتصال بالخادم أثناء الاسترجاع');
    } finally {
      setSyncingDb(false);
    }
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    const endpoint = needsSetup ? '/api/admin/setup' : '/api/admin/login';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({
          username: usernameInput.trim(),
          password: passwordInput,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setAuthError(data.error || 'تعذر تسجيل الدخول');
        if (data.needsSetup) setNeedsSetup(true);
        return;
      }
      setAuthenticated(true);
      setNeedsSetup(false);
      setAdminUser(data.username);
      setNewUserInput(data.username);
      setPasswordInput('');
      await loadDashboard();
    } catch {
      setAuthError('حدث خطأ في الاتصال بالخادم');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/api/admin/logout', {method: 'POST', credentials: 'include'});
    setAuthenticated(false);
    setDashboard(null);
  };

  const handleSaveSettings = async (override?: SiteSettings) => {
    const basePayload = override || settingsDraft;
    if (!basePayload) return;
    const payload: SiteSettings = {
      ...basePayload,
      configUpdatedAt: Date.now(),
    };
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) {
        const savedSettings: SiteSettings = data.settings;
        setSettingsDraft(savedSettings);
        setDashboard((prev) =>
          prev ? {...prev, snapshot: {...prev.snapshot, settings: savedSettings}} : prev,
        );
        onSettingsUpdated?.(savedSettings);
        if (cloudUser && isVerifiedAdminUser(cloudUser)) {
          try {
            await saveSiteConfigInCloud(cloudUser, savedSettings);
            setCloudSyncError(null);
            showToast('ok', 'تم الحفظ والمزامنة الدائمة في قاعدة البيانات وعلى الموقع فوراً');
          } catch (cloudErr) {
            const msg = cloudErr instanceof Error ? cloudErr.message : 'فشلت المزامنة السحابية';
            setCloudSyncError(msg);
            showToast('err', `تم الحفظ على الخادم، لكن تعذر الحفظ في Firestore: ${msg}`);
          }
        } else {
          showToast(
            'ok',
            'تم حفظ الإعدادات على الخادم — اربط حساب Google الإداري للمزامنة الدائمة عبر Firestore',
          );
        }
      } else {
        showToast('err', data.error || 'فشل حفظ الإعدادات');
      }
    } catch {
      showToast('err', 'تعذر حفظ الإعدادات');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleForceSync = async () => {
    const start = Date.now();
    try {
      const res = await fetch('/api/admin/sync', {method: 'POST', credentials: 'include'});
      const data = await res.json();
      if (data.ok) {
        if (cloudUser && isVerifiedAdminUser(cloudUser)) {
          void appendAutomationLogInCloud(cloudUser, {
            jobId: 'upstream_sync',
            status: 'ok',
            summary: `مزامنة فورية للكتالوج (#${data.revision || platformRevision})`,
            durationMs: Date.now() - start,
          }).catch(() => {});
        }
        showToast('ok', 'تم تحديث ومزامنة الكتالوج من المصدر بنجاح');
        await loadDashboard();
        onCatalogMutated?.();
      } else {
        showToast('err', data.error || 'تعذر المزامنة');
      }
    } catch {
      showToast('err', 'حدث خطأ أثناء المزامنة');
    }
  };

  const handleAddCurated = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/admin/curated', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({
          title: curatedTitle,
          url: curatedUrl,
          poster: curatedPoster,
          type: curatedType,
          badge: curatedBadge,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        let cloudWarn = false;
        if (cloudUser && isVerifiedAdminUser(cloudUser)) {
          try {
            await pinCuratedPickInCloud(cloudUser, {
              id: curatedUrl.trim(),
              title: curatedTitle.trim(),
              url: curatedUrl.trim(),
              poster: curatedPoster.trim(),
              type: curatedType,
              badge: curatedBadge.trim(),
            });
          } catch {
            cloudWarn = true;
          }
        }
        setCuratedTitle('');
        setCuratedUrl('');
        setCuratedPoster('');
        showToast(
          cloudWarn ? 'err' : 'ok',
          cloudWarn
            ? 'تم التثبيت محلياً لكن تعذرت مزامنته مع Firestore'
            : 'تم تثبيت العمل في المختارات بشكل دائم',
        );
        await loadDashboard();
        onCatalogMutated?.();
      } else {
        showToast('err', data.error || 'تحقق من صحة الرابط والبيانات');
      }
    } catch {
      showToast('err', 'تعذر إضافة العمل للمختارات');
    }
  };

  const handleRemoveCurated = async (url: string) => {
    const res = await fetch('/api/admin/curated', {
      method: 'DELETE',
      headers: {'Content-Type': 'application/json'},
      credentials: 'include',
      body: JSON.stringify({url}),
    });
    const data = await res.json();
    if (data.ok) {
      let cloudWarn = false;
      if (cloudUser && isVerifiedAdminUser(cloudUser)) {
        try {
          await removeCuratedPickInCloud(cloudUser, url);
        } catch {
          cloudWarn = true;
        }
      }
      showToast(
        cloudWarn ? 'err' : 'ok',
        cloudWarn ? 'تمت الإزالة محلياً فقط — تعذر الحذف من Firestore' : 'تمت الإزالة من المختارات',
      );
      await loadDashboard();
      onCatalogMutated?.();
    }
  };

  const handleMoveCurated = async (idx: number, dir: -1 | 1) => {
    const list = dashboard?.snapshot.curatedOverrides || [];
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const copy = [...list];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    const res = await fetch('/api/admin/curated/reorder', {
      method: 'PUT',
      headers: {'Content-Type': 'application/json'},
      credentials: 'include',
      body: JSON.stringify({urls: copy.map((c) => c.url)}),
    });
    if ((await res.json()).ok) {
      await loadDashboard();
      onCatalogMutated?.();
    }
  };

  const handleToggleHidden = async (url: string, hidden: boolean) => {
    if (!url.trim()) return;
    const res = await fetch('/api/admin/hidden', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      credentials: 'include',
      body: JSON.stringify({url: url.trim(), hidden}),
    });
    const data = await res.json();
    if (data.ok) {
      let cloudWarn = false;
      if (cloudUser && isVerifiedAdminUser(cloudUser)) {
        try {
          await setHiddenItemInCloud(cloudUser, url.trim(), hidden);
        } catch {
          cloudWarn = true;
        }
      }
      setHideUrlInput('');
      showToast(
        cloudWarn ? 'err' : 'ok',
        cloudWarn
          ? 'تم التحديث محلياً فقط — تعذرت المزامنة مع Firestore'
          : hidden
            ? 'تم إخفاء الرابط من المنصة بشكل دائم'
            : 'تمت إعادة إظهار الرابط بشكل دائم',
      );
      await loadDashboard();
      onCatalogMutated?.();
    }
  };

  const handleCreateCustomMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    const servers: CustomServerEntry[] = customServerUrl.trim()
      ? [
          {
            name: 'eilin-direct',
            label: customServerLabel.trim() || 'سيرفر أيلين المباشر',
            url: customServerUrl.trim(),
            mode: customServerMode,
            quality: '4K / Full HD',
          },
        ]
      : [];

    const episodes: CustomEpisodeEntry[] =
      customType === 'series'
        ? [
            {
              id: 'ep1',
              title: customEpTitle.trim() || 'الحلقة 1',
              episodeNumber: '1',
              poster: customPoster.trim() || undefined,
              servers,
            },
          ]
        : [];

    const payload: Partial<CustomMediaEntry> = {
      title: customTitle.trim(),
      type: customType,
      poster: customPoster.trim(),
      widePoster: customWidePoster.trim() || undefined,
      story: customStory.trim(),
      cast: customCast
        .split('،')
        .join(',')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      badge: customBadge.trim() || 'حصري على ايلين',
      featured: customFeatured,
      servers: customType === 'series' ? [] : servers,
      episodes,
    };

    const res = await fetch('/api/admin/custom-media', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      credentials: 'include',
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.ok) {
      let cloudWarn = false;
      if (cloudUser && isVerifiedAdminUser(cloudUser) && data.entry) {
        try {
          await saveCustomMediaInCloud(cloudUser, data.entry);
        } catch {
          cloudWarn = true;
        }
      }
      setCustomTitle('');
      setCustomPoster('');
      setCustomWidePoster('');
      setCustomStory('');
      setCustomCast('');
      setCustomServerUrl('');
      showToast(
        cloudWarn ? 'err' : 'ok',
        cloudWarn
          ? 'تم حفظ العمل محلياً فقط — تعذرت مزامنته مع Firestore'
          : 'تمت إضافة العمل الحصري إلى المنصة وقاعدة البيانات',
      );
      await loadDashboard();
      onCatalogMutated?.();
    } else {
      showToast('err', data.error || 'تعذر حفظ العمل');
    }
  };

  const handleDeleteCustom = async (id: string) => {
    const res = await fetch(`/api/admin/custom-media/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'include',
    });
    if ((await res.json()).ok) {
      let cloudWarn = false;
      if (cloudUser && isVerifiedAdminUser(cloudUser)) {
        try {
          await deleteCustomMediaInCloud(cloudUser, id);
        } catch {
          cloudWarn = true;
        }
      }
      showToast(
        cloudWarn ? 'err' : 'ok',
        cloudWarn ? 'تم الحذف محلياً فقط — تعذر الحذف من Firestore' : 'تم حذف العمل المخصص بشكل دائم',
      );
      await loadDashboard();
      onCatalogMutated?.();
    }
  };

  const handleToggleServerEnabled = (serverKey: string) => {
    if (!settingsDraft) return;
    const disabled = new Set(settingsDraft.disabledServers);
    if (disabled.has(serverKey)) {
      disabled.delete(serverKey);
    } else {
      disabled.add(serverKey);
    }
    const next = {...settingsDraft, disabledServers: [...disabled]};
    setSettingsDraft(next);
    void handleSaveSettings(next);
  };

  const handleMoveServerOrder = (idx: number, dir: -1 | 1) => {
    if (!settingsDraft) return;
    const target = idx + dir;
    if (target < 0 || target >= settingsDraft.serverOrder.length) return;
    const copy = [...settingsDraft.serverOrder];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    const next = {...settingsDraft, serverOrder: copy};
    setSettingsDraft(next);
    void handleSaveSettings(next);
  };

  const handleProbeServers = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!probeUrl.trim()) return;
    setProbing(true);
    setProbeResult(null);
    try {
      const res = await fetch('/api/admin/probe-servers', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({url: probeUrl.trim()}),
      });
      const data = await res.json();
      if (data.ok) {
        setProbeResult({
          title: data.title,
          rawServers: data.rawServers,
          resolvedStreams: data.resolvedStreams,
        });
      } else {
        showToast('err', data.error || 'تعذر فحص السيرفرات');
      }
    } catch {
      showToast('err', 'تعذر الاتصال بخدمة الفحص');
    } finally {
      setProbing(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/change-password', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      credentials: 'include',
      body: JSON.stringify({
        currentPassword: currentPassInput,
        newUsername: newUserInput,
        newPassword: newPassInput,
      }),
    });
    const data = await res.json();
    if (data.ok) {
      setCurrentPassInput('');
      setNewPassInput('');
      setAdminUser(data.username);
      showToast('ok', 'تم تحديث بيانات الدخول الآمنة بنجاح');
    } else {
      showToast('err', data.error || 'تعذر تحديث كلمة المرور');
    }
  };

  const handleInspectExternalSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sourceInspectUrl.trim()) return;
    setInspectingSource(true);
    setInspectedSource(null);
    try {
      const res = await fetch('/api/admin/sources/inspect', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({baseUrl: sourceInspectUrl.trim()}),
      });
      const data = await res.json();
      if (data.ok) {
        setInspectedSource({
          name: data.name,
          baseUrl: data.baseUrl,
          sections: data.sections || [],
          previewItems: data.previewItems || [],
        });
        showToast('ok', `تم فحص ${data.name} واستخراج ${(data.sections || []).length} أقسام`);
      } else {
        showToast('err', data.error || 'تعذر فحص الرابط');
      }
    } catch {
      showToast('err', 'تعذر الاتصال بخدمة فحص المصادر');
    } finally {
      setInspectingSource(false);
    }
  };

  const handleSaveInspectedSource = async () => {
    if (!inspectedSource) return;
    setSavingSource(true);
    try {
      const res = await fetch('/api/admin/sources', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({
          name: inspectedSource.name,
          baseUrl: inspectedSource.baseUrl,
          enabled: true,
          autoSync: true,
          sections: inspectedSource.sections,
          syncNow: true,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        let cloudWarn = false;
        if (cloudUser && isVerifiedAdminUser(cloudUser) && data.source) {
          try {
            await saveExternalSourceInCloud(cloudUser, data.source);
          } catch {
            cloudWarn = true;
          }
        }
        setInspectedSource(null);
        setSourceInspectUrl('');
        showToast(
          cloudWarn ? 'err' : 'ok',
          cloudWarn
            ? 'تم اعتماد المصدر محلياً فقط — تعذرت مزامنته مع Firestore'
            : 'تم اعتماد المصدر وجلب الأقسام مع منع التكرار',
        );
        await loadDashboard();
        onCatalogMutated?.();
      } else {
        showToast('err', data.error || 'تعذر حفظ المصدر');
      }
    } catch {
      showToast('err', 'حدث خطأ أثناء حفظ المصدر');
    } finally {
      setSavingSource(false);
    }
  };

  const handleToggleExternalSource = async (src: ExternalSourceConfig) => {
    try {
      const res = await fetch('/api/admin/sources', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify({...src, enabled: !src.enabled, syncNow: true}),
      });
      const data = await res.json();
      if (data.ok) {
        let cloudWarn = false;
        if (cloudUser && isVerifiedAdminUser(cloudUser) && data.source) {
          try {
            await saveExternalSourceInCloud(cloudUser, data.source);
          } catch {
            cloudWarn = true;
          }
        }
        showToast(
          cloudWarn ? 'err' : 'ok',
          cloudWarn
            ? 'تم التحديث محلياً فقط — تعذرت مزامنته مع Firestore'
            : !src.enabled
              ? 'تم تفعيل المصدر الخارجي'
              : 'تم إيقاف المصدر الخارجي',
        );
        await loadDashboard();
        onCatalogMutated?.();
      }
    } catch {
      showToast('err', 'تعذر تحديث حالة المصدر');
    }
  };

  const handleDeleteExternalSource = async (id: string) => {
    try {
      const res = await fetch(`/api/admin/sources/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if ((await res.json()).ok) {
        let cloudWarn = false;
        if (cloudUser && isVerifiedAdminUser(cloudUser)) {
          try {
            await deleteExternalSourceInCloud(cloudUser, id);
          } catch {
            cloudWarn = true;
          }
        }
        showToast(
          cloudWarn ? 'err' : 'ok',
          cloudWarn ? 'تم الحذف محلياً فقط — تعذر الحذف من Firestore' : 'تم حذف المصدر وأقسامه المستوردة',
        );
        await loadDashboard();
        onCatalogMutated?.();
      }
    } catch {
      showToast('err', 'تعذر حذف المصدر');
    }
  };

  const handleSaveAndroidBridge = async (override?: AndroidBridgeSettings) => {
    const payload = override || androidDraft;
    if (!payload) return;
    setSavingAndroid(true);
    try {
      const res = await fetch('/api/admin/android-bridge', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        credentials: 'include',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.ok) {
        setAndroidDraft(data.androidBridge);
        let cloudWarn = false;
        if (cloudUser && isVerifiedAdminUser(cloudUser) && data.androidBridge) {
          try {
            await saveAndroidBridgeConfigInCloud(cloudUser, data.androidBridge);
          } catch {
            cloudWarn = true;
          }
        }
        showToast(
          cloudWarn ? 'err' : 'ok',
          cloudWarn
            ? 'تم الحفظ محلياً فقط — تعذرت مزامنة إعدادات الأندرويد مع Firestore'
            : 'تم حفظ إعدادات سيرفر الأندرويد الصامت بشكل دائم',
        );
        await loadDashboard();
      } else {
        showToast('err', data.error || 'تعذر حفظ إعدادات السيرفر');
      }
    } catch {
      showToast('err', 'حدث خطأ أثناء حفظ إعدادات الأندرويد');
    } finally {
      setSavingAndroid(false);
    }
  };

  const handleCopyPermanentKey = async () => {
    if (!permanentKey) return;
    try {
      await navigator.clipboard.writeText(permanentKey);
      setKeyCopied(true);
      showToast('ok', 'تم نسخ مفتاح X-API-Key الدائم لتطبيق الأندرويد');
      window.setTimeout(() => setKeyCopied(false), 2000);
    } catch {
      showToast('err', 'تعذر نسخ المفتاح تلقائياً — انسخه يدوياً');
    }
  };

  const handlePushLiveNow = async () => {
    setPushingLive(true);
    const start = Date.now();
    try {
      const res = await fetch('/api/admin/android-bridge/push-now', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (data.ok) {
        if (typeof data.liveAndroidClients === 'number') {
          setLiveClients(data.liveAndroidClients);
        }
        if (typeof data.event?.revision === 'number') {
          setPlatformRevision(data.event.revision);
        }
        if (cloudUser && isVerifiedAdminUser(cloudUser)) {
          void appendAutomationLogInCloud(cloudUser, {
            jobId: 'android_bridge',
            status: 'ok',
            summary: `بث لحظي لتطبيق الأندرويد (#${data.event?.revision || platformRevision})`,
            durationMs: Date.now() - start,
          }).catch(() => {});
        }
        showToast('ok', 'تم بث التحديث اللحظي لجميع أجهزة الأندرويد المتصلة');
        await loadDashboard();
        onCatalogMutated?.();
      } else {
        showToast('err', data.error || 'تعذر إرسال التحديث اللحظي');
      }
    } catch {
      showToast('err', 'حدث خطأ أثناء إرسال التحديث اللحظي');
    } finally {
      setPushingLive(false);
    }
  };

  const handleTestAndroidSilentSync = async () => {
    setTestingAndroidSync(true);
    try {
      const headers: Record<string, string> = {};
      if (permanentKey) {
        headers['X-API-Key'] = permanentKey;
      }
      const res = await fetch('/api/android/silent-sync?refresh=1', {headers});
      const data = await res.json();
      if (data.ok && data.catalog) {
        setAndroidTestPreview({
          revision: data.revision,
          latestCount: (data.catalog.latestEpisodes || []).length,
          moviesCount: (data.catalog.movies || []).length,
          seriesCount: (data.catalog.series || []).length,
          customSectionsCount: (data.catalog.customSections || []).length,
        });
        showToast('ok', 'سيرفر الأندرويد الصامت استجاب بالمفتاح الدائم بنجاح');
      } else {
        showToast('err', data.error || 'تعذر اختبار المزامنة بالمفتاح الدائم');
      }
    } catch {
      showToast('err', 'تعذر الاتصال بسيرفر الأندرويد');
    } finally {
      setTestingAndroidSync(false);
    }
  };

  if (sessionLoading) {
    return (
      <div className="min-h-dvh bg-[#050304] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-2 border-red-500/25 border-t-red-500 animate-spin" />
      </div>
    );
  }

  // Hidden Login / First-Run Claim Gate
  if (!authenticated) {
    return (
      <div
        dir="rtl"
        className="min-h-dvh bg-[#050304] text-[#F4F5F8] flex flex-col items-center justify-center p-4 sm:p-6"
      >
        <div className="w-full max-w-md rounded-3xl bg-[#100608] border border-white/[0.08] p-6 sm:p-8 shadow-2xl space-y-6 animate-view-enter">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img
                src={EILIN_LOGO_URL}
                alt="ايلين"
                className="w-11 h-11 aspect-square rounded-2xl object-cover ring-1 ring-red-500/50"
              />
              <span className="text-lg font-extrabold text-white">ايلين</span>
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-zinc-300 cursor-pointer"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>المنصة</span>
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-rose-400">
              <ShieldCheck className="w-4 h-4" />
              <span>بوابة الإدارة المخفية</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white">
              {needsSetup ? 'تفعيل حساب الإدارة لأول مرة' : 'تسجيل دخول لوحة التحكم'}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
              {needsSetup
                ? 'أدخل اسم المستخدم وكلمة المرور لاعتماد صلاحية إدارة منصة أيلين وتشفيرهما.'
                : 'أدخل بيانات الإدارة المعتمدة للوصول إلى إعدادات المنصة والسيرفرات والمحتوى.'}
            </p>
          </div>

          <form onSubmit={handleAuthSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="admin-user" className="block text-xs font-semibold text-zinc-300">
                اسم المستخدم
              </label>
              <input
                id="admin-user"
                type="text"
                required
                autoComplete="username"
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="اسم المستخدم"
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#050304] border border-white/10 focus:border-red-500 text-sm text-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-pass" className="block text-xs font-semibold text-zinc-300">
                كلمة المرور
              </label>
              <input
                id="admin-pass"
                type="password"
                required
                autoComplete={needsSetup ? 'new-password' : 'current-password'}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="••••••••"
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#050304] border border-white/10 focus:border-red-500 text-sm text-white focus:outline-none"
              />
            </div>

            {authError && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-xs font-medium text-rose-200">
                {authError}
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] hover:brightness-110 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer disabled:opacity-60"
            >
              <Lock className="w-4 h-4" />
              <span>
                {authSubmitting
                  ? 'جاري التحقق...'
                  : needsSetup
                    ? 'حفظ البيانات والدخول للوحة التحكم'
                    : 'دخول لوحة التحكم'}
              </span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const tabs: Array<{id: AdminTab; label: string; icon: typeof LayoutDashboard}> = [
    {id: 'overview', label: 'نظرة عامة', icon: LayoutDashboard},
    {id: 'database', label: 'قاعدة البيانات والأتمتة', icon: Database},
    {id: 'settings', label: 'المنصة والانترو', icon: Settings},
    {id: 'catalog', label: 'المختارات والمحتوى', icon: Film},
    {id: 'sources', label: 'المصادر الخارجية', icon: Globe},
    {id: 'servers', label: 'السيرفرات والبث', icon: Server},
    {id: 'android', label: 'سيرفر الأندرويد الصامت', icon: Smartphone},
    {id: 'integration', label: 'ربط التطبيق و API', icon: Code2},
    {id: 'security', label: 'الحساب والأمان', icon: KeyRound},
  ];

  return (
    <div dir="rtl" className="min-h-dvh bg-[#050304] text-[#F4F5F8] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-[#0A0406] border-b lg:border-b-0 lg:border-l border-white/[0.08] p-4 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/[0.07]">
            <div className="flex items-center gap-2.5">
              <img
                src={settingsDraft?.logoUrl || EILIN_LOGO_URL}
                alt="ايلين"
                className="w-9 h-9 aspect-square rounded-xl object-cover ring-1 ring-red-500/50"
              />
              <div>
                <p className="text-sm font-bold text-white">إدارة أيلين</p>
                <p className="text-[11px] text-rose-400 font-mono-nums">{adminUser}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onExitAdmin}
              className="lg:hidden px-3 py-1.5 rounded-lg bg-white/[0.06] text-xs text-zinc-200"
            >
              الموقع
            </button>
          </div>

          <nav className="flex lg:flex-col gap-1.5 overflow-x-auto no-scrollbar">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                    active
                      ? 'bg-gradient-to-l from-[#E50914]/25 to-[#7A0008]/15 border border-red-500/45 text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-rose-400' : ''}`} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:flex flex-col gap-2 pt-4 border-t border-white/[0.07]">
          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs font-semibold text-zinc-200 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للمنصة</span>
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/20 text-xs font-semibold text-rose-300 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-4 sm:p-6 lg:p-8 max-w-6xl space-y-6">
        {/* Permanent Database Sync Bar */}
        <div
          className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-2xl border backdrop-blur-md text-xs sm:text-sm ${
            isCloudAdmin && !cloudSyncError
              ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-100'
              : 'bg-[#18070B]/90 border-[#F5D393]/35 text-[#F5D393]'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Database
              className={`w-4 h-4 shrink-0 ${
                isCloudAdmin && !cloudSyncError ? 'text-emerald-400' : 'text-[#F5D393]'
              }`}
            />
            <span className="font-semibold leading-[1.35]">
              {isCloudAdmin && !cloudSyncError
                ? 'المزامنة الدائمة مفعّلة — أي تعديل يُحفظ مباشرة في قاعدة البيانات وعلى الموقع فوراً'
                : cloudSyncError
                  ? `تنبيه مزامنة Firestore: ${cloudSyncError}`
                  : 'الحفظ حالياً على الخادم المحلي فقط — اربط حساب الإدارة السحابي للحفظ الدائم في Firestore'}
            </span>
          </div>
          {!isCloudAdmin ? (
            <button
              type="button"
              onClick={() => void handleSignInGoogleCloud()}
              className="btn-crimson-primary px-3.5 py-1.5 rounded-xl text-white text-xs font-bold whitespace-nowrap cursor-pointer"
            >
              ربط قاعدة البيانات الآن
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handlePushLocalToFirestore()}
              disabled={syncingDb}
              className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-xs font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              {syncingDb ? 'جاري المزامنة...' : 'رفع ومزامنة الكل'}
            </button>
          )}
        </div>

        {toast && (
          <div
            className={`p-3.5 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-2 ${
              toast.kind === 'ok'
                ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-200'
                : 'bg-rose-500/15 border-rose-500/35 text-rose-200'
            }`}
          >
            <Check className="w-4 h-4 shrink-0" />
            <span>{toast.text}</span>
          </div>
        )}

        {dashLoading && !dashboard ? (
          <div className="py-20 flex items-center justify-center">
            <div className="w-8 h-8 rounded-full border-2 border-red-500/25 border-t-red-500 animate-spin" />
          </div>
        ) : (
          dashboard && (
            <>
              {/* TAB 1: DATABASE & REAL-TIME AUTOMATION */}
              {activeTab === 'database' && (
                <DatabaseAutomationTab
                  cloudUser={cloudUser}
                  isCloudAdmin={isCloudAdmin}
                  adminEmailHint={ADMIN_EMAIL}
                  onSignInGoogle={handleSignInGoogleCloud}
                  onSignOutGoogle={handleSignOutGoogleCloud}
                  jobs={automationJobs}
                  serverLogs={automationLogs}
                  cloudLogs={cloudLogs}
                  collectionCounts={cloudCounts}
                  revision={platformRevision}
                  liveAndroidClients={liveClients}
                  sseConnected={sseConnected}
                  runningJobId={runningJobId}
                  syncingDb={syncingDb}
                  onRunJob={handleRunAutomationJob}
                  onPushLocalToFirestore={handlePushLocalToFirestore}
                  onHydrateServerFromFirestore={handleHydrateServerFromFirestore}
                />
              )}

              {/* TAB 2: OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-6 animate-view-enter">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
                    <div>
                      <h1 className="text-xl sm:text-2xl font-bold text-white">
                        لوحة التحكم الشاملة — منصة أيلين
                      </h1>
                      <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                        إدارة كاملة للمحتوى، السيرفرات، الانترو، المشغل، وربط التطبيق
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleForceSync}
                      className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer"
                    >
                      <RefreshCw className="w-4 h-4" />
                      <span>مزامنة فورية من المصدر</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                      {label: 'المختارات اليومية', val: dashboard.catalogSummary.featuredCount},
                      {label: 'أحدث الحلقات', val: dashboard.catalogSummary.latestCount},
                      {label: 'المسلسلات', val: dashboard.catalogSummary.seriesCount},
                      {label: 'الأفلام المترجمة', val: dashboard.catalogSummary.moviesCount},
                      {label: 'أعمال مخصصة', val: dashboard.snapshot.customMedia.length},
                      {label: 'عناصر مخفية', val: dashboard.snapshot.hiddenUrls.length},
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-2xl bg-[#100608] border border-white/[0.07] p-4 space-y-1"
                      >
                        <p className="text-xs text-zinc-400">{stat.label}</p>
                        <p className="text-2xl font-bold text-white font-mono-nums">{stat.val}</p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-3">
                    <h2 className="text-sm sm:text-base font-bold text-white">حالة المنصة والربط</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                      <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                        <span className="text-zinc-400">المصدر الرئيسي</span>
                        <span dir="ltr" className="font-mono text-rose-300">
                          {dashboard.system.upstreamSource}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                        <span className="text-zinc-400">مفتاح الربط الدائم (X-API-Key)</span>
                        <span className="text-emerald-300 font-semibold">
                          مفعل ودائم · إصدار #{platformRevision}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                        <span className="text-zinc-400">أجهزة الأندرويد المتصلة لحظياً</span>
                        <span className="font-mono-nums text-rose-300 font-bold">
                          {liveClients} جهاز
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                        <span className="text-zinc-400">الانترو السينمائي</span>
                        <span className="font-mono-nums text-zinc-200">
                          {dashboard.snapshot.settings.introEnabled
                            ? `${dashboard.snapshot.settings.introDurationMs / 1000} ثوانٍ`
                            : 'متوقف'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                        <span className="text-zinc-400">العناصر المخزنة بالذاكرة</span>
                        <span className="font-mono-nums text-zinc-200">
                          {dashboard.system.cacheEntries}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2: SETTINGS */}
              {activeTab === 'settings' && settingsDraft && (
                <div className="space-y-6 animate-view-enter">
                  <div className="flex items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
                    <h1 className="text-xl sm:text-2xl font-bold text-white">
                      إعدادات المنصة والانترو والمشغل ({PLAYER_LOGO_EFFECTS.length} تأثيراً)
                    </h1>
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => handleSaveSettings()}
                      className="btn-crimson-primary inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-4 h-4" />
                      <span>{savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
                    </button>
                  </div>

                  {/* Identity & Cinematic Intro */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-rose-400">الهوية والانترو السينمائي</h2>
                      <div className="flex items-center gap-3 p-3 rounded-xl bg-[#050304] border border-white/[0.07]">
                        <img
                          src={settingsDraft.logoUrl || EILIN_LOGO_URL}
                          alt="شعار ايلين"
                          className="w-12 h-12 aspect-square rounded-xl object-cover ring-1 ring-red-500/50 shrink-0"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <label className="text-[11px] text-zinc-400 block">رابط أيقونة المنصة والمشغل</label>
                          <input
                            type="text"
                            dir="ltr"
                            value={settingsDraft.logoUrl || EILIN_LOGO_URL}
                            onChange={(e) =>
                              setSettingsDraft({...settingsDraft, logoUrl: e.target.value})
                            }
                            className="w-full min-h-[36px] px-3 rounded-lg bg-[#10080A] border border-white/10 text-xs text-white font-mono"
                          />
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">اسم المنصة</label>
                        <input
                          type="text"
                          value={settingsDraft.siteName}
                          onChange={(e) =>
                            setSettingsDraft({...settingsDraft, siteName: e.target.value})
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">النص الترحيبي داخل الانترو (يظهر سينمائياً)</label>
                        <input
                          type="text"
                          value={settingsDraft.introSubtitle}
                          onChange={(e) =>
                            setSettingsDraft({...settingsDraft, introSubtitle: e.target.value})
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400 flex items-center justify-between gap-2">
                          <span>رابط فيديو الانترو التركي (MP4 بدون كلمات)</span>
                          <button
                            type="button"
                            onClick={() =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introVideoUrl: DEFAULT_INTRO_VIDEO_URL,
                              })
                            }
                            className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>الافتراضي</span>
                          </button>
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={settingsDraft.introVideoUrl ?? DEFAULT_INTRO_VIDEO_URL}
                          onChange={(e) =>
                            setSettingsDraft({...settingsDraft, introVideoUrl: e.target.value})
                          }
                          placeholder={DEFAULT_INTRO_VIDEO_URL}
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white font-mono"
                        />
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                        <label className="text-xs text-zinc-400 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <Download className="w-3.5 h-3.5 text-rose-400" />
                            <span>رابط تحميل التطبيق (داخل قسم تحميل التطبيق)</span>
                          </span>
                          <span className="inline-flex items-center gap-2.5">
                            <button
                              type="button"
                              onClick={() =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  appDownloadUrl: DEFAULT_APP_DOWNLOAD_URL,
                                })
                              }
                              className="inline-flex items-center gap-1 text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>الافتراضي</span>
                            </button>
                            <a
                              href={
                                /^https?:\/\//i.test((settingsDraft.appDownloadUrl || '').trim())
                                  ? (settingsDraft.appDownloadUrl || '').trim()
                                  : DEFAULT_APP_DOWNLOAD_URL
                              }
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-white"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span>اختبار</span>
                            </a>
                          </span>
                        </label>
                        <input
                          type="url"
                          dir="ltr"
                          value={settingsDraft.appDownloadUrl ?? DEFAULT_APP_DOWNLOAD_URL}
                          onChange={(e) =>
                            setSettingsDraft({...settingsDraft, appDownloadUrl: e.target.value})
                          }
                          placeholder={DEFAULT_APP_DOWNLOAD_URL}
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 focus:border-red-500 focus:outline-none text-xs text-white font-mono"
                        />
                        <p className="text-[11px] text-zinc-500">
                          يُفتح هذا الرابط مباشرة عند ضغط المستخدم على أيقونة ايلين داخل قسم تحميل التطبيق (يدعم روابط https/http فقط).
                        </p>
                      </div>

                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <label className="text-xs text-[#F5D393] font-semibold">
                            تأثير ظهور النص الترحيبي ({INTRO_TEXT_EFFECTS.length} تأثيراً إبداعياً)
                          </label>
                          <button
                            type="button"
                            onClick={() => setPreviewIntroOpen(true)}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-red-600/20 border border-red-500/40 text-[11px] font-bold text-rose-200 hover:bg-red-600/35 transition cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>معاينة الانترو الآن</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2 max-h-60 overflow-y-auto pl-1">
                          {INTRO_TEXT_EFFECTS.map((item) => {
                            const selected =
                              (settingsDraft.introTextEffect || 'word-cascade') === item.id;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    introTextEffect: item.id as IntroTextEffect,
                                  })
                                }
                                className={`min-h-[38px] px-3 py-2 rounded-xl border text-right text-[11px] font-semibold transition cursor-pointer flex items-center justify-between gap-2 ${
                                  selected
                                    ? 'bg-red-600/25 border-red-500 text-white shadow-[0_0_16px_rgba(229,9,20,0.3)]'
                                    : 'bg-[#050304] border-white/[0.08] text-zinc-300 hover:border-white/25 hover:text-white'
                                }`}
                              >
                                <span className="truncate">{item.name}</span>
                                {selected && <Check className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
                              </button>
                            );
                          })}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-white/[0.06]">
                          <div className="space-y-1">
                            <label className="text-[11px] text-zinc-400">تأثير اسم المنصة</label>
                            <select
                              value={settingsDraft.introTitleEffect || 'gold-shimmer'}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  introTitleEffect: e.target.value as IntroTextEffect,
                                })
                              }
                              className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              {INTRO_TEXT_EFFECTS.map((ef) => (
                                <option key={ef.id} value={ef.id}>
                                  {ef.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-zinc-400">حجم نصوص الانترو</label>
                            <select
                              value={settingsDraft.introTextSize || 'md'}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  introTextSize: e.target.value as 'sm' | 'md' | 'lg',
                                })
                              }
                              className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="sm">صغير أنيق</option>
                              <option value="md">متوسط متوازن</option>
                              <option value="lg">كبير سينمائي</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-zinc-400">لون توهج الانترو</label>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="color"
                                value={settingsDraft.introGlowColor || '#FF1E2D'}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    introGlowColor: e.target.value,
                                  })
                                }
                                className="w-10 h-[38px] rounded-xl bg-[#050304] border border-white/10 p-0.5 cursor-pointer shrink-0"
                              />
                              <div className="flex flex-wrap gap-1">
                                {['#FF1E2D', '#F5D393', '#FFFFFF', '#38BDF8'].map((hex) => (
                                  <button
                                    key={hex}
                                    type="button"
                                    aria-label={`اختيار اللون ${hex}`}
                                    onClick={() =>
                                      setSettingsDraft({...settingsDraft, introGlowColor: hex})
                                    }
                                    className={`w-5 h-5 rounded-full border cursor-pointer ${
                                      (settingsDraft.introGlowColor || '#FF1E2D').toLowerCase() ===
                                      hex.toLowerCase()
                                        ? 'border-white scale-110'
                                        : 'border-white/25'
                                    }`}
                                    style={{backgroundColor: hex}}
                                  />
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-xs text-zinc-400">حركة الأيقونة</label>
                          <select
                            value={settingsDraft.introEffect || 'crimson-burst'}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introEffect: e.target.value as IntroEffect,
                              })
                            }
                            className="w-full min-h-[42px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                          >
                            <option value="crimson-burst">انفجار ضوئي قرمزي</option>
                            <option value="cinema-zoom">زوم سينمائي عميق</option>
                            <option value="focus-reveal">ظهور بؤري ناعم</option>
                            <option value="anamorphic-rise">صعود أنامورفيك</option>
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs text-zinc-400">
                            المدة: <span className="font-mono-nums text-rose-300 font-bold">{settingsDraft.introDurationMs / 1000}s</span>
                          </label>
                          <input
                            type="range"
                            min={1800}
                            max={12000}
                            step={200}
                            value={settingsDraft.introDurationMs}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introDurationMs: Number(e.target.value),
                              })
                            }
                            className="w-full accent-rose-600 cursor-pointer mt-2"
                          />
                        </div>
                      </div>

                      {/* Expanded Complete Intro Controls */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">نص شريط التاج العلوي</label>
                          <input
                            type="text"
                            value={settingsDraft.introRibbonText ?? 'عمل أصلي · جودة 4K HDR'}
                            onChange={(e) =>
                              setSettingsDraft({...settingsDraft, introRibbonText: e.target.value})
                            }
                            className="w-full min-h-[38px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">رابط خلفية الانترو البديلة (اختياري)</label>
                          <input
                            type="text"
                            dir="ltr"
                            placeholder="/assets/splash-backdrop-4k.jpg"
                            value={settingsDraft.introBackdropUrl || ''}
                            onChange={(e) =>
                              setSettingsDraft({...settingsDraft, introBackdropUrl: e.target.value})
                            }
                            className="w-full min-h-[38px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">
                            حجم الشعار: <span className="font-mono-nums text-rose-300">{Math.round((settingsDraft.introLogoScale ?? 1) * 100)}%</span>
                          </label>
                          <input
                            type="range"
                            min={0.65}
                            max={1.45}
                            step={0.05}
                            value={settingsDraft.introLogoScale ?? 1}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introLogoScale: Number(e.target.value),
                              })
                            }
                            className="w-full accent-rose-600 cursor-pointer"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">
                            وضوح الفيديو: <span className="font-mono-nums text-rose-300">{Math.round((settingsDraft.introVideoOpacity ?? 0.72) * 100)}%</span>
                          </label>
                          <input
                            type="range"
                            min={0.15}
                            max={1}
                            step={0.05}
                            value={settingsDraft.introVideoOpacity ?? 0.72}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introVideoOpacity: Number(e.target.value),
                              })
                            }
                            className="w-full accent-rose-600 cursor-pointer"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">
                            تعتيم الخلفية: <span className="font-mono-nums text-rose-300">{Math.round((settingsDraft.introBgOverlayOpacity ?? 0.72) * 100)}%</span>
                          </label>
                          <input
                            type="range"
                            min={0.2}
                            max={0.95}
                            step={0.05}
                            value={settingsDraft.introBgOverlayOpacity ?? 0.72}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introBgOverlayOpacity: Number(e.target.value),
                              })
                            }
                            className="w-full accent-rose-600 cursor-pointer"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 text-xs">
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">تفعيل الانترو عند التشغيل</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.introEnabled}
                            onChange={(e) =>
                              setSettingsDraft({...settingsDraft, introEnabled: e.target.checked})
                            }
                            className="w-4 h-4 accent-rose-600 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">إظهار إطار شريط السينما</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.introShowFilmstrip ?? true}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introShowFilmstrip: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">إظهار الشعار داخل الانترو</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.introShowLogo ?? true}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introShowLogo: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">إظهار الشريط العلوي (4K)</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.introShowRibbon ?? true}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introShowRibbon: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">إظهار الفاصل الذهبي</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.introShowDivider ?? true}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introShowDivider: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">عرض الانترو مرة واحدة للجلسة</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.introOncePerSession ?? false}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introOncePerSession: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600 cursor-pointer"
                          />
                        </label>
                        <label className="sm:col-span-2 flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-amber-500/20 cursor-pointer">
                          <span className="text-amber-200 font-semibold">إظهار كلمة «تخطي» في الانترو (مخفية افتراضياً)</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.introShowSkipButton ?? false}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                introShowSkipButton: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600 cursor-pointer"
                          />
                        </label>
                      </div>
                    </div>

                    {/* Player Basics & Live Watermark Preview */}
                    <div className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-rose-400">معاينة حية وإعدادات المشغل</h2>

                      {/* Live Preview Stage */}
                      <div className="relative h-40 rounded-2xl bg-[radial-gradient(circle_at_30%_30%,#2A0B11_0%,#090507_65%,#000_100%)] border border-red-500/25 flex items-center justify-center overflow-hidden p-4">
                        <span className="absolute top-2.5 right-3 text-[11px] text-zinc-400 font-semibold">
                          معاينة الشعار داخل المشغل
                        </span>
                        <PlayerWatermark
                          previewMode
                          visible={settingsDraft.showPlayerWatermark}
                          logoUrl={settingsDraft.logoUrl || EILIN_LOGO_URL}
                          position={settingsDraft.watermarkPosition}
                          effectId={settingsDraft.playerLogoEffect || 'glow-crimson-pulse'}
                          speed={settingsDraft.playerLogoSpeed ?? 1}
                          size={settingsDraft.playerLogoSize || 'md'}
                          opacity={settingsDraft.playerLogoOpacity ?? 0.95}
                          frame={settingsDraft.playerLogoFrame || 'crimson'}
                          logoText={settingsDraft.logoText}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">إظهار الشعار</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.showPlayerWatermark}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                showPlayerWatermark: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.07] cursor-pointer">
                          <span className="text-zinc-200">تشغيل التالي تلقائياً</span>
                          <input
                            type="checkbox"
                            checked={settingsDraft.autoPlayNextEpisode}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                autoPlayNextEpisode: e.target.checked,
                              })
                            }
                            className="w-4 h-4 accent-rose-600"
                          />
                        </label>
                      </div>

                      {/* Full Site-Wide Controls Panel */}
                      <div className="pt-3 border-t border-white/[0.08] space-y-3">
                        <h3 className="text-xs font-extrabold text-[#F5D393]">
                          تحكم كامل بكل مفاصل المنصة والأقسام
                        </h3>
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          {(
                            [
                              ['showHero', 'إظهار البانر الرئيسي'],
                              ['showContinueWatching', 'قسم تابع المشاهدة'],
                              ['showLatestEpisodes', 'قسم أحدث الحلقات'],
                              ['showAllSeries', 'قسم المسلسلات'],
                              ['showMovies', 'قسم الأفلام'],
                              ['showCompletedSeries', 'قسم المسلسلات الكاملة'],
                              ['showCustomSections', 'الأقسام المستوردة'],
                              ['showDownloadNav', 'قسم تحميل التطبيق'],
                              ['showFavoritesNav', 'زر المفضلة'],
                              ['showSearchButton', 'زر البحث'],
                              ['showAccountButton', 'زر الحساب السحابي'],
                              ['showTvClock', 'ساعة التلفاز'],
                              ['heroShowBadge', 'شارة العمل في البانر'],
                              ['heroShowDescription', 'وصف العمل في البانر'],
                            ] as Array<[keyof NonNullable<SiteSettings['siteControls']>, string]>
                          ).map(([key, label]) => (
                            <label
                              key={key}
                              className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#050304] border border-white/[0.06] cursor-pointer"
                            >
                              <span className="text-zinc-200 truncate">{label}</span>
                              <input
                                type="checkbox"
                                checked={(settingsDraft.siteControls?.[key] as boolean | undefined) ?? true}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    siteControls: {
                                      ...(settingsDraft.siteControls || {}),
                                      [key]: e.target.checked,
                                    },
                                  })
                                }
                                className="w-3.5 h-3.5 accent-rose-600 shrink-0"
                              />
                            </label>
                          ))}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          <div className="space-y-1">
                            <label className="text-[11px] text-zinc-400">عنوان أحدث الحلقات</label>
                            <input
                              type="text"
                              value={settingsDraft.siteControls?.sectionTitles?.latestEpisodes ?? 'أحدث الحلقات'}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  siteControls: {
                                    ...(settingsDraft.siteControls || {}),
                                    sectionTitles: {
                                      ...(settingsDraft.siteControls?.sectionTitles || {}),
                                      latestEpisodes: e.target.value,
                                    },
                                  },
                                })
                              }
                              className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#050304] border border-white/10 text-xs text-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-zinc-400">عنوان المسلسلات</label>
                            <input
                              type="text"
                              value={settingsDraft.siteControls?.sectionTitles?.allSeries ?? 'المسلسلات التركية'}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  siteControls: {
                                    ...(settingsDraft.siteControls || {}),
                                    sectionTitles: {
                                      ...(settingsDraft.siteControls?.sectionTitles || {}),
                                      allSeries: e.target.value,
                                    },
                                  },
                                })
                              }
                              className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#050304] border border-white/10 text-xs text-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-zinc-400">عنوان الأفلام</label>
                            <input
                              type="text"
                              value={settingsDraft.siteControls?.sectionTitles?.movies ?? 'الأفلام المترجمة'}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  siteControls: {
                                    ...(settingsDraft.siteControls || {}),
                                    sectionTitles: {
                                      ...(settingsDraft.siteControls?.sectionTitles || {}),
                                      movies: e.target.value,
                                    },
                                  },
                                })
                              }
                              className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#050304] border border-white/10 text-xs text-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[11px] text-zinc-400">نص حقوق الفوتر</label>
                            <input
                              type="text"
                              value={settingsDraft.siteControls?.footerText ?? 'جميع الحقوق محفوظة لمنصة ايلين'}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  siteControls: {
                                    ...(settingsDraft.siteControls || {}),
                                    footerText: e.target.value,
                                  },
                                })
                              }
                              className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#050304] border border-white/10 text-xs text-white"
                            />
                          </div>
                        </div>

                        {/* Announcement Bar & Maintenance Mode */}
                        <div className="rounded-xl bg-[#050304] border border-white/[0.08] p-3 space-y-2.5 text-xs">
                          <label className="flex items-center justify-between gap-2 cursor-pointer">
                            <span className="font-bold text-zinc-100">شريط إعلاني أعلى المنصة</span>
                            <input
                              type="checkbox"
                              checked={settingsDraft.siteControls?.announcementEnabled ?? false}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  siteControls: {
                                    ...(settingsDraft.siteControls || {}),
                                    announcementEnabled: e.target.checked,
                                  },
                                })
                              }
                              className="w-4 h-4 accent-rose-600"
                            />
                          </label>
                          {settingsDraft.siteControls?.announcementEnabled && (
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                              <input
                                type="text"
                                placeholder="نص الإعلان للمشاهدين..."
                                value={settingsDraft.siteControls?.announcementText || ''}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    siteControls: {
                                      ...(settingsDraft.siteControls || {}),
                                      announcementText: e.target.value,
                                    },
                                  })
                                }
                                className="sm:col-span-2 min-h-[36px] px-3 rounded-lg bg-[#10080A] border border-white/10 text-xs text-white"
                              />
                              <select
                                value={settingsDraft.siteControls?.announcementBg || 'crimson'}
                                onChange={(e) =>
                                  setSettingsDraft({
                                    ...settingsDraft,
                                    siteControls: {
                                      ...(settingsDraft.siteControls || {}),
                                      announcementBg: e.target.value as 'crimson' | 'gold' | 'obsidian',
                                    },
                                  })
                                }
                                className="min-h-[36px] px-2.5 rounded-lg bg-[#10080A] border border-white/10 text-xs text-white"
                              >
                                <option value="crimson">قرمزي</option>
                                <option value="gold">ذهبي</option>
                                <option value="obsidian">داكن</option>
                              </select>
                            </div>
                          )}

                          <label className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06] cursor-pointer">
                            <span className="font-bold text-amber-300">وضع الصيانة المؤقت</span>
                            <input
                              type="checkbox"
                              checked={settingsDraft.siteControls?.maintenanceMode ?? false}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  siteControls: {
                                    ...(settingsDraft.siteControls || {}),
                                    maintenanceMode: e.target.checked,
                                  },
                                })
                              }
                              className="w-4 h-4 accent-amber-500"
                            />
                          </label>
                          {settingsDraft.siteControls?.maintenanceMode && (
                            <input
                              type="text"
                              placeholder="رسالة وضع الصيانة..."
                              value={settingsDraft.siteControls?.maintenanceMessage || ''}
                              onChange={(e) =>
                                setSettingsDraft({
                                  ...settingsDraft,
                                  siteControls: {
                                    ...(settingsDraft.siteControls || {}),
                                    maintenanceMessage: e.target.value,
                                  },
                                })
                              }
                              className="w-full min-h-[36px] px-3 rounded-lg bg-[#10080A] border border-amber-500/30 text-xs text-white"
                            />
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">الموقع</label>
                          <select
                            value={settingsDraft.watermarkPosition}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                watermarkPosition: e.target.value as WatermarkPosition,
                              })
                            }
                            className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                          >
                            <option value="top-right">أعلى اليمين</option>
                            <option value="top-left">أعلى اليسار</option>
                            <option value="bottom-right">أسفل اليمين</option>
                            <option value="bottom-left">أسفل اليسار</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">الحجم</label>
                          <select
                            value={settingsDraft.playerLogoSize || 'md'}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                playerLogoSize: e.target.value as PlayerLogoSize,
                              })
                            }
                            className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                          >
                            <option value="sm">صغير</option>
                            <option value="md">متوسط</option>
                            <option value="lg">كبير</option>
                            <option value="xl">ضخم (TV)</option>
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-[11px] text-zinc-400">الإطار</label>
                          <select
                            value={settingsDraft.playerLogoFrame || 'rounded'}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                playerLogoFrame: e.target.value as PlayerLogoFrame,
                              })
                            }
                            className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                          >
                            <option value="rounded">حواف ناعمة</option>
                            <option value="crimson">إطار قرمزي</option>
                            <option value="circle">دائري</option>
                            <option value="glass">زجاجي</option>
                            <option value="none">بدون إطار</option>
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="space-y-1">
                          <label className="text-zinc-400">
                            السرعة: <span className="font-mono-nums text-rose-300">{settingsDraft.playerLogoSpeed ?? 1}x</span>
                          </label>
                          <input
                            type="range"
                            min={0.4}
                            max={2.5}
                            step={0.1}
                            value={settingsDraft.playerLogoSpeed ?? 1}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                playerLogoSpeed: Number(e.target.value),
                              })
                            }
                            className="w-full accent-rose-600"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-zinc-400">
                            الشفافية: <span className="font-mono-nums text-rose-300">{Math.round((settingsDraft.playerLogoOpacity ?? 0.95) * 100)}%</span>
                          </label>
                          <input
                            type="range"
                            min={0.25}
                            max={1}
                            step={0.05}
                            value={settingsDraft.playerLogoOpacity ?? 0.95}
                            onChange={(e) =>
                              setSettingsDraft({
                                ...settingsDraft,
                                playerLogoOpacity: Number(e.target.value),
                              })
                            }
                            className="w-full accent-rose-600"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Emerging Text Behind Logo Control Panel */}
                  {(() => {
                    const lt: LogoTextConfig = settingsDraft.logoText || {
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
                    };
                    const patchLt = (p: Partial<LogoTextConfig>) =>
                      setSettingsDraft({...settingsDraft, logoText: {...lt, ...p}});
                    return (
                      <div className="rounded-2xl bg-[#10080A] border border-red-500/25 p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                            <Sliders className="w-4 h-4 text-rose-400" />
                            <span>النص المتحرك الخارج من خلف الشعار داخل المشغل</span>
                          </h2>
                          <label className="inline-flex items-center gap-2 text-xs font-bold text-zinc-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={lt.enabled}
                              onChange={(e) => patchLt({enabled: e.target.checked})}
                              className="w-5 h-5 accent-rose-600"
                            />
                            <span>{lt.enabled ? 'مفعل' : 'متوقف'}</span>
                          </label>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                          <div className="md:col-span-2 space-y-1">
                            <label className="text-xs text-zinc-400">النص الظاهر من خلف الشعار</label>
                            <input
                              type="text"
                              value={lt.text}
                              onChange={(e) => patchLt({text: e.target.value})}
                              placeholder="مثال: ايلين • بدون إعلانات"
                              className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">طريقة الظهور</label>
                            <select
                              value={lt.displayMode}
                              onChange={(e) =>
                                patchLt({
                                  displayMode: e.target.value as LogoTextConfig['displayMode'],
                                })
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="permanent">دائم (ظاهر باستمرار)</option>
                              <option value="repeat">متكرر كل فترة زمنية</option>
                              <option value="once">مرة واحدة عند التشغيل</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">جهة الخروج</label>
                            <select
                              value={lt.position}
                              onChange={(e) =>
                                patchLt({position: e.target.value as LogoTextConfig['position']})
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="left">يسار الشعار</option>
                              <option value="right">يمين الشعار</option>
                              <option value="bottom">أسفل الشعار</option>
                              <option value="top">أعلى الشعار</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                          <div className="lg:col-span-2 space-y-1">
                            <label className="text-xs text-zinc-400">تأثير خروج النص</label>
                            <select
                              value={lt.effect}
                              onChange={(e) =>
                                patchLt({effect: e.target.value as LogoTextEffectId})
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              {LOGO_TEXT_EFFECTS.map((ef) => (
                                <option key={ef.id} value={ef.id}>
                                  {ef.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">خلفية النص</label>
                            <select
                              value={lt.bgStyle}
                              onChange={(e) =>
                                patchLt({bgStyle: e.target.value as LogoTextConfig['bgStyle']})
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="glass">زجاجي داكن</option>
                              <option value="crimson">أحمر سينمائي</option>
                              <option value="transparent">شفاف</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">حجم الخط</label>
                            <select
                              value={lt.fontSize}
                              onChange={(e) =>
                                patchLt({fontSize: e.target.value as LogoTextConfig['fontSize']})
                              }
                              className="w-full min-h-[40px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="sm">صغير</option>
                              <option value="md">متوسط</option>
                              <option value="lg">كبير</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">لون النص</label>
                            <input
                              type="color"
                              value={lt.textColor || '#FFFFFF'}
                              onChange={(e) => patchLt({textColor: e.target.value})}
                              className="w-full h-[40px] rounded-xl bg-[#050304] border border-white/10 p-1 cursor-pointer"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-2 border-t border-white/[0.06]">
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">لون توهج النص</label>
                            <input
                              type="color"
                              value={lt.glowColor || '#FF1E2D'}
                              onChange={(e) => patchLt({glowColor: e.target.value})}
                              className="w-full h-[38px] rounded-xl bg-[#050304] border border-white/10 p-1 cursor-pointer"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">
                              السرعة: <span className="font-mono-nums text-rose-300 font-bold">{lt.animationSpeed ?? 1}x</span>
                            </label>
                            <input
                              type="range"
                              min={0.5}
                              max={2.5}
                              step={0.1}
                              value={lt.animationSpeed ?? 1}
                              onChange={(e) => patchLt({animationSpeed: Number(e.target.value)})}
                              className="w-full accent-rose-600 mt-2"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">تباعد الأحرف</label>
                            <select
                              value={lt.letterSpacing || 'normal'}
                              onChange={(e) =>
                                patchLt({
                                  letterSpacing: e.target.value as LogoTextConfig['letterSpacing'],
                                })
                              }
                              className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="normal">عادي</option>
                              <option value="wide">واسع</option>
                              <option value="wider">عريض فخم</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">سُمك الخط</label>
                            <select
                              value={lt.fontWeight || 'bold'}
                              onChange={(e) =>
                                patchLt({
                                  fontWeight: e.target.value as LogoTextConfig['fontWeight'],
                                })
                              }
                              className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="semibold">شبه عريض</option>
                              <option value="bold">عريض</option>
                              <option value="black">فائق السُمك</option>
                            </select>
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs text-zinc-400">إطار شريط النص</label>
                            <select
                              value={lt.borderStyle || 'subtle'}
                              onChange={(e) =>
                                patchLt({
                                  borderStyle: e.target.value as LogoTextConfig['borderStyle'],
                                })
                              }
                              className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                            >
                              <option value="none">بدون إطار</option>
                              <option value="subtle">ناعم زجاجي</option>
                              <option value="crimson">إطار قرمزي متوهج</option>
                              <option value="gold">إطار ذهبي ملكي</option>
                            </select>
                          </div>
                        </div>

                        {lt.displayMode !== 'permanent' && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                            <div className="space-y-1">
                              <label className="text-zinc-400">
                                مدة البقاء ظاهراً: <span className="font-mono-nums text-rose-300 font-bold">{lt.durationSeconds} ثانية</span>
                              </label>
                              <input
                                type="range"
                                min={2}
                                max={30}
                                value={lt.durationSeconds}
                                onChange={(e) => patchLt({durationSeconds: Number(e.target.value)})}
                                className="w-full accent-rose-600"
                              />
                            </div>
                            {lt.displayMode === 'repeat' && (
                              <div className="space-y-1">
                                <label className="text-zinc-400">
                                  التكرار كل: <span className="font-mono-nums text-rose-300 font-bold">{lt.intervalSeconds} ثانية</span>
                                </label>
                                <input
                                  type="range"
                                  min={5}
                                  max={120}
                                  value={lt.intervalSeconds}
                                  onChange={(e) => patchLt({intervalSeconds: Number(e.target.value)})}
                                  className="w-full accent-rose-600"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* 108 Animated Player Logo Effects Selector */}
                  <div className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="text-sm sm:text-base font-bold text-white">
                        مكتبة تأثيرات الشعار المتحركة داخل المشغل ({PLAYER_LOGO_EFFECTS.length} تأثيراً احترافياً)
                      </h2>
                      <input
                        type="search"
                        value={effectSearch}
                        onChange={(e) => setEffectSearch(e.target.value)}
                        placeholder="ابحث في التأثيرات..."
                        className="w-full sm:w-56 min-h-[38px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                      />
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEffectCategoryFilter('all')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                          effectCategoryFilter === 'all'
                            ? 'bg-red-600 text-white'
                            : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
                        }`}
                      >
                        الكل ({PLAYER_LOGO_EFFECTS.length})
                      </button>
                      {(Object.keys(EFFECT_CATEGORY_LABELS) as LogoEffectCategory[]).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setEffectCategoryFilter(cat)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                            effectCategoryFilter === cat
                              ? 'bg-red-600 text-white'
                              : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12]'
                          }`}
                        >
                          {EFFECT_CATEGORY_LABELS[cat]}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 max-h-96 overflow-y-auto pl-1">
                      {PLAYER_LOGO_EFFECTS.filter((fx) => {
                        const matchCat =
                          effectCategoryFilter === 'all' || fx.category === effectCategoryFilter;
                        const q = effectSearch.trim().toLowerCase();
                        const matchSearch =
                          !q ||
                          fx.name.toLowerCase().includes(q) ||
                          fx.categoryLabel.toLowerCase().includes(q) ||
                          fx.id.toLowerCase().includes(q);
                        return matchCat && matchSearch;
                      }).map((fx) => {
                        const selected = (settingsDraft.playerLogoEffect || 'glow-crimson-pulse') === fx.id;
                        return (
                          <button
                            key={fx.id}
                            type="button"
                            onClick={() =>
                              setSettingsDraft({
                                ...settingsDraft,
                                playerLogoEffect: fx.id,
                              })
                            }
                            className={`p-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                              selected
                                ? 'bg-red-600/22 border-red-500 text-white shadow-[0_0_16px_rgba(229,9,20,0.4)]'
                                : 'bg-[#050304] border-white/[0.07] text-zinc-300 hover:border-red-500/45 hover:text-white'
                            }`}
                          >
                            <p className="text-xs font-bold leading-snug">{fx.name}</p>
                            <p className="text-[10px] text-zinc-500 mt-0.5">{fx.categoryLabel}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: CATALOG, CURATED & CUSTOM MEDIA */}
              {activeTab === 'catalog' && (
                <div className="space-y-6 animate-view-enter">
                  <h1 className="text-xl sm:text-2xl font-bold text-white border-b border-white/[0.07] pb-4">
                    إدارة المختارات والمحتوى المخصص والإخفاء
                  </h1>

                  {/* Add Custom Media */}
                  <form
                    onSubmit={handleCreateCustomMedia}
                    className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-4"
                  >
                    <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Plus className="w-4 h-4 text-rose-400" />
                      <span>إضافة فيلم / مسلسل / حلقة حصرية مباشرة</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        placeholder="عنوان العمل..."
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <select
                        value={customType}
                        onChange={(e) => setCustomType(e.target.value as MediaType)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      >
                        <option value="movie">فيلم</option>
                        <option value="series">مسلسل</option>
                        <option value="episode">حلقة منفردة</option>
                      </select>
                      <input
                        type="text"
                        placeholder="الشارة (مثل: حصري 4K)"
                        value={customBadge}
                        onChange={(e) => setCustomBadge(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="url"
                        placeholder="رابط البوستر العمودي (HTTPS)"
                        value={customPoster}
                        onChange={(e) => setCustomPoster(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="url"
                        placeholder="رابط الغلاف العريض للواجهة (اختياري)"
                        value={customWidePoster}
                        onChange={(e) => setCustomWidePoster(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="text"
                        placeholder="طاقم العمل (مفصولاً بفاصلة)"
                        value={customCast}
                        onChange={(e) => setCustomCast(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                    </div>

                    <textarea
                      rows={2}
                      placeholder="القصة والوصف..."
                      value={customStory}
                      onChange={(e) => setCustomStory(e.target.value)}
                      className="w-full p-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
                      {customType === 'series' && (
                        <input
                          type="text"
                          placeholder="اسم الحلقة الأولى"
                          value={customEpTitle}
                          onChange={(e) => setCustomEpTitle(e.target.value)}
                          className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                        />
                      )}
                      <input
                        type="text"
                        placeholder="اسم السيرفر"
                        value={customServerLabel}
                        onChange={(e) => setCustomServerLabel(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <select
                        value={customServerMode}
                        onChange={(e) =>
                          setCustomServerMode(e.target.value as 'hls' | 'mp4' | 'iframe')
                        }
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      >
                        <option value="hls">بث مباشر HLS (.m3u8)</option>
                        <option value="mp4">ملف مباشر MP4</option>
                        <option value="iframe">مشغل مدمج Iframe</option>
                      </select>
                      <input
                        type="url"
                        placeholder="رابط البث المباشر (m3u8 / mp4 / embed)"
                        value={customServerUrl}
                        onChange={(e) => setCustomServerUrl(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customFeatured}
                          onChange={(e) => setCustomFeatured(e.target.checked)}
                          className="w-4 h-4 accent-red-500"
                        />
                        <span>عرض في المختارات الرئيسية بالواجهة والتطبيق</span>
                      </label>
                      <button
                        type="submit"
                        className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white text-xs sm:text-sm font-bold cursor-pointer"
                      >
                        نشر العمل في المنصة
                      </button>
                    </div>
                  </form>

                  {/* Custom Media Table */}
                  {dashboard.snapshot.customMedia.length > 0 && (
                    <div className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-3">
                      <h2 className="text-sm font-bold text-rose-300">
                        الأعمال الحصرية المضافة ({dashboard.snapshot.customMedia.length})
                      </h2>
                      <div className="divide-y divide-white/[0.06]">
                        {dashboard.snapshot.customMedia.map((item) => (
                          <div
                            key={item.id}
                            className="py-3 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-white truncate">{item.title}</p>
                              <p className="text-xs text-zinc-400">
                                {item.type} · {item.badge}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteCustom(item.id)}
                              className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                              aria-label="حذف"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Curated Spotlight Management */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <form
                      onSubmit={handleAddCurated}
                      className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-3"
                    >
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Radio className="w-4 h-4 text-rose-400" />
                        <span>تثبيت عمل في المختارات الرئيسية</span>
                      </h2>
                      <input
                        type="text"
                        required
                        placeholder="عنوان العمل"
                        value={curatedTitle}
                        onChange={(e) => setCuratedTitle(e.target.value)}
                        className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="url"
                        required
                        placeholder="رابط العمل من المصدر (https://qeseh.net/...)"
                        value={curatedUrl}
                        onChange={(e) => setCuratedUrl(e.target.value)}
                        className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="url"
                          placeholder="رابط البوستر"
                          value={curatedPoster}
                          onChange={(e) => setCuratedPoster(e.target.value)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                        />
                        <select
                          value={curatedType}
                          onChange={(e) => setCuratedType(e.target.value as MediaType)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                        >
                          <option value="series">مسلسل</option>
                          <option value="movie">فيلم</option>
                          <option value="episode">حلقة</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        placeholder="الشارة"
                        value={curatedBadge}
                        onChange={(e) => setCuratedBadge(e.target.value)}
                        className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                      <button
                        type="submit"
                        className="w-full min-h-[42px] rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs sm:text-sm cursor-pointer"
                      >
                        تثبيت في المختارات
                      </button>
                    </form>

                    {/* Curated List & Hidden URLs */}
                    <div className="space-y-4">
                      <div className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-3">
                        <h2 className="text-sm font-bold text-white">
                          المختارات المثبتة ({dashboard.snapshot.curatedOverrides.length})
                        </h2>
                        {dashboard.snapshot.curatedOverrides.length === 0 ? (
                          <p className="text-xs text-zinc-400">
                            لا توجد اختيارات مثبتة يدوياً حالياً؛ يتم عرض المختارات التلقائية المتجددة يومياً.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {dashboard.snapshot.curatedOverrides.map((c: MediaItem, idx: number) => (
                              <div
                                key={c.url}
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#050304] border border-white/[0.06]"
                              >
                                <span className="text-xs font-bold text-white truncate flex-1">
                                  {c.title}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleMoveCurated(idx, -1)}
                                    className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 cursor-pointer"
                                    aria-label="رفع للأعلى"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleMoveCurated(idx, 1)}
                                    className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 cursor-pointer"
                                    aria-label="خفض للأسفل"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveCurated(c.url)}
                                    className="p-1.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                                    aria-label="إزالة"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-3">
                        <h2 className="text-sm font-bold text-white">إخفاء روابط من الكتالوج</h2>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            placeholder="https://qeseh.net/..."
                            value={hideUrlInput}
                            onChange={(e) => setHideUrlInput(e.target.value)}
                            className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#050304] border border-white/10 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleToggleHidden(hideUrlInput, true)}
                            className="px-4 rounded-xl bg-white/10 hover:bg-rose-500/20 text-xs font-semibold text-white cursor-pointer"
                          >
                            إخفاء
                          </button>
                        </div>
                        {dashboard.snapshot.hiddenUrls.length > 0 && (
                          <div className="space-y-1.5 max-h-36 overflow-y-auto">
                            {dashboard.snapshot.hiddenUrls.map((u) => (
                              <div
                                key={u}
                                className="flex items-center justify-between gap-2 text-xs text-zinc-400 bg-[#050304] px-3 py-1.5 rounded-lg"
                              >
                                <span dir="ltr" className="truncate">
                                  {u}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleHidden(u, false)}
                                  className="text-rose-300 hover:underline shrink-0 cursor-pointer"
                                >
                                  إظهار
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3.5: EXTERNAL MULTI-SOURCE IMPORTER WITH DEDUPLICATION */}
              {activeTab === 'sources' && (
                <div className="space-y-6 animate-view-enter">
                  <div className="border-b border-white/[0.07] pb-4 space-y-1">
                    <h1 className="text-xl sm:text-2xl font-bold text-white">
                      إدارة المصادر الخارجية واستيراد الأقسام
                    </h1>
                    <p className="text-xs sm:text-sm text-zinc-400">
                      أضف رابط أي موقع أو مصدر إضافي، واستخرج أقسامه تلقائياً مع منع جلب المسلسلات أو الأفلام المكررة نهائياً.
                    </p>
                  </div>

                  {/* Source Inspector Form */}
                  <form
                    onSubmit={handleInspectExternalSource}
                    className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-4"
                  >
                    <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Globe className="w-4 h-4 text-rose-400" />
                      <span>إضافة وفحص مصدر خارجي جديد</span>
                    </h2>
                    <div className="flex flex-col sm:flex-row gap-3">
                      <input
                        type="url"
                        required
                        dir="ltr"
                        placeholder="https://example-cinema.com"
                        value={sourceInspectUrl}
                        onChange={(e) => setSourceInspectUrl(e.target.value)}
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#050304] border border-white/10 text-sm text-white focus:border-red-500 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={inspectingSource}
                        className="btn-cinema-primary min-h-[44px] px-6 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {inspectingSource ? 'جاري فحص الموقع...' : 'فحص واستخراج الأقسام'}
                      </button>
                    </div>
                  </form>

                  {/* Discovered Sections & Preview */}
                  {inspectedSource && (
                    <div className="rounded-2xl bg-[#100608] border border-red-500/35 p-5 space-y-5 animate-view-enter">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3">
                        <div className="space-y-1">
                          <label className="text-xs text-zinc-400 block">اسم المصدر في المنصة</label>
                          <input
                            type="text"
                            value={inspectedSource.name}
                            onChange={(e) =>
                              setInspectedSource({...inspectedSource, name: e.target.value})
                            }
                            className="min-h-[38px] px-3 rounded-lg bg-[#050304] border border-white/15 text-sm font-bold text-white"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={savingSource}
                          onClick={handleSaveInspectedSource}
                          className="btn-cinema-primary min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-l from-emerald-500 to-teal-500 text-white font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
                        >
                          {savingSource ? 'جاري الاستيراد...' : 'اعتماد وحفظ المصدر واستيراد الأقسام الآن'}
                        </button>
                      </div>

                      <div className="space-y-2.5">
                        <h3 className="text-xs sm:text-sm font-bold text-rose-300">
                          الأقسام المستخرجة ({inspectedSource.sections.length})
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {inspectedSource.sections.map((sec, idx) => (
                            <div
                              key={sec.id}
                              className="p-3 rounded-xl bg-[#050304] border border-white/[0.07] flex items-center justify-between gap-2"
                            >
                              <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={sec.enabled}
                                  onChange={(e) => {
                                    const copy = [...inspectedSource.sections];
                                    copy[idx] = {...sec, enabled: e.target.checked};
                                    setInspectedSource({...inspectedSource, sections: copy});
                                  }}
                                  className="w-4 h-4 accent-red-500 shrink-0"
                                />
                                <div className="min-w-0">
                                  <p className="text-xs sm:text-sm font-bold text-white truncate">
                                    {sec.title}
                                  </p>
                                  <p dir="ltr" className="text-[11px] text-zinc-500 truncate">
                                    {sec.url}
                                  </p>
                                </div>
                              </label>
                              <select
                                value={sec.targetType}
                                onChange={(e) => {
                                  const copy = [...inspectedSource.sections];
                                  copy[idx] = {
                                    ...sec,
                                    targetType: e.target.value as ExternalSourceSection['targetType'],
                                  };
                                  setInspectedSource({...inspectedSource, sections: copy});
                                }}
                                className="min-h-[34px] px-2.5 rounded-lg bg-[#100608] border border-white/10 text-xs text-rose-300 shrink-0"
                              >
                                <option value="section">قسم مستقل بالرئيسية</option>
                                <option value="series">دمج في المسلسلات</option>
                                <option value="movies">دمج في الأفلام</option>
                                <option value="latest">دمج في أحدث الحلقات</option>
                              </select>
                            </div>
                          ))}
                        </div>
                      </div>

                      {inspectedSource.previewItems.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs text-zinc-400">
                            معاينة سريعة من محتوى المصدر ({inspectedSource.previewItems.length}):
                          </p>
                          <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                            {inspectedSource.previewItems.slice(0, 6).map((item) => (
                              <div
                                key={item.id}
                                className="rounded-xl bg-[#050304] border border-white/[0.06] overflow-hidden"
                              >
                                <img
                                  src={item.poster}
                                  alt={item.title}
                                  referrerPolicy="no-referrer"
                                  className="w-full aspect-[2/3] object-cover"
                                />
                                <p className="p-1.5 text-[11px] text-zinc-200 line-clamp-1">
                                  {item.title}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Registered External Sources List */}
                  <div className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-sm sm:text-base font-bold text-white">
                        المصادر المربوطة حالياً ({dashboard.snapshot.externalSources.length})
                      </h2>
                      <button
                        type="button"
                        onClick={handleForceSync}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-rose-300 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>مزامنة ومنع التكرار الآن</span>
                      </button>
                    </div>

                    {dashboard.snapshot.externalSources.length === 0 ? (
                      <p className="text-xs sm:text-sm text-zinc-400">
                        لم تتم إضافة مصادر خارجية بعد. أضف أي رابط موقع في الحقل أعلاه لاستيراد أقسامه دون تكرار.
                      </p>
                    ) : (
                      <div className="space-y-3">
                        {dashboard.snapshot.externalSources.map((src) => (
                          <div
                            key={src.id}
                            className="p-4 rounded-xl bg-[#050304] border border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-bold text-white">{src.name}</span>
                                <span aria-hidden="true" className="text-zinc-600">
                                  ·
                                </span>
                                <span dir="ltr" className="text-xs text-zinc-400 truncate">
                                  {src.baseUrl}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-400 font-mono-nums">
                                الأقسام المفعلة: {src.sections.filter((s) => s.enabled).length}
                                {typeof src.lastImportedCount === 'number' && (
                                  <>
                                    {' '}
                                    · آخر جلب: {src.lastImportedCount} جديد · تم تجنب{' '}
                                    {src.lastSkippedDuplicates || 0} مكرر
                                  </>
                                )}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleExternalSource(src)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                                  src.enabled
                                    ? 'bg-emerald-500/15 text-emerald-300'
                                    : 'bg-zinc-500/15 text-zinc-400'
                                }`}
                              >
                                {src.enabled ? 'مفعل' : 'متوقف'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteExternalSource(src.id)}
                                className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                                aria-label="حذف المصدر"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB 4: SERVERS & PROBE */}
              {activeTab === 'servers' && settingsDraft && (
                <div className="space-y-6 animate-view-enter">
                  <h1 className="text-xl sm:text-2xl font-bold text-white border-b border-white/[0.07] pb-4">
                    ترتيب والتحكم في سيرفرات البث
                  </h1>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-3">
                      <h2 className="text-sm font-bold text-white">أولوية وحالة السيرفرات</h2>
                      <p className="text-xs text-zinc-400">
                        يتحكم هذا الترتيب في السيرفر الافتراضي داخل مشغل أيلين وواجهات API التطبيق.
                      </p>
                      <div className="space-y-2">
                        {settingsDraft.serverOrder.map((srvKey, idx) => {
                          const isDisabled = settingsDraft.disabledServers.includes(srvKey);
                          return (
                            <div
                              key={srvKey}
                              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#050304] border border-white/[0.06]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="font-mono-nums text-xs text-rose-400 w-5">
                                  {idx + 1}.
                                </span>
                                <span
                                  className={`text-xs sm:text-sm font-semibold truncate ${
                                    isDisabled ? 'text-zinc-500 line-through' : 'text-white'
                                  }`}
                                >
                                  {SERVER_LABELS[srvKey] || srvKey}
                                </span>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleMoveServerOrder(idx, -1)}
                                  className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 cursor-pointer"
                                  aria-label="تقديم"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleMoveServerOrder(idx, 1)}
                                  className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-zinc-300 cursor-pointer"
                                  aria-label="تأخير"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleServerEnabled(srvKey)}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer flex items-center gap-1 ${
                                    isDisabled
                                      ? 'bg-rose-500/15 text-rose-300'
                                      : 'bg-emerald-500/15 text-emerald-300'
                                  }`}
                                >
                                  {isDisabled ? (
                                    <>
                                      <EyeOff className="w-3 h-3" />
                                      <span>معطل</span>
                                    </>
                                  ) : (
                                    <>
                                      <Eye className="w-3 h-3" />
                                      <span>مفعل</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Search className="w-4 h-4 text-rose-400" />
                        <span>فحص سحب السيرفرات لأي حلقة أو فيلم</span>
                      </h2>
                      <form onSubmit={handleProbeServers} className="flex gap-2">
                        <input
                          type="url"
                          required
                          placeholder="https://qeseh.net/..."
                          value={probeUrl}
                          onChange={(e) => setProbeUrl(e.target.value)}
                          className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-xs sm:text-sm text-white"
                        />
                        <button
                          type="submit"
                          disabled={probing}
                          className="px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
                        >
                          {probing ? 'جاري الفحص...' : 'فحص'}
                        </button>
                      </form>

                      {probeResult && (
                        <div className="space-y-3 pt-2">
                          <p className="text-sm font-bold text-white">{probeResult.title}</p>
                          <div className="space-y-1.5 max-h-80 overflow-y-auto">
                            {probeResult.resolvedStreams.map((st, idx) => (
                              <div
                                key={`${st.name}-${idx}`}
                                className="p-3 rounded-xl bg-[#050304] border border-white/[0.06] space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-rose-300">
                                    {st.label || st.name}
                                  </span>
                                  <span className="text-[11px] font-mono text-emerald-300">
                                    {st.mode.toUpperCase()}
                                  </span>
                                </div>
                                <p dir="ltr" className="text-[11px] font-mono text-zinc-400 truncate">
                                  {st.proxyUrl || st.url}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4.5: INTERNAL SILENT ANDROID SERVER BRIDGE & PERMANENT X-API-KEY */}
              {activeTab === 'android' && androidDraft && (
                <div className="space-y-6 animate-view-enter">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-4">
                    <div>
                      <h1 className="text-xl sm:text-2xl font-bold text-white">
                        سيرفر الإرسال اللحظي ومفتاح الربط الدائم للأندرويد
                      </h1>
                      <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                        مفتاح <span dir="ltr" className="font-mono text-rose-300">X-API-Key</span> واحد دائم غير قابل للتغيير يرسل كل المحتوى والتحديثات لتطبيق الأندرويد لحظياً عبر SSE.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={pushingLive}
                        onClick={handlePushLiveNow}
                        className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600/35 border border-rose-500/50 text-rose-200 text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                      >
                        <Radio className="w-4 h-4" />
                        <span>{pushingLive ? 'جاري البث...' : 'إرسال تحديث لحظي للتطبيق الآن'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingAndroid}
                        onClick={() => handleSaveAndroidBridge()}
                        className="btn-crimson-primary inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                      >
                        <Save className="w-4 h-4" />
                        <span>{savingAndroid ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Permanent Immutable X-API-Key Hero Card */}
                  <div className="rounded-2xl bg-gradient-to-l from-[#1C0609] via-[#120709] to-[#0B0406] border border-rose-500/45 shadow-[0_0_32px_rgba(229,9,20,0.18)] p-5 sm:p-6 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="inline-flex items-center gap-2 text-xs font-bold text-rose-400">
                          <ShieldCheck className="w-4 h-4" />
                          <span>مفتاح الربط الدائم — واحد فقط غير قابل للتغيير</span>
                        </div>
                        <h2 className="text-base sm:text-lg font-extrabold text-white">
                          X-API-Key الموحّد لمنصة أيلين وتطبيق الأندرويد
                        </h2>
                      </div>
                      <div className="flex items-center gap-2 text-xs font-mono-nums">
                        <span className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold">
                          إصدار البيانات #{platformRevision}
                        </span>
                        <span className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 font-bold">
                          متصل الآن: {liveClients} جهاز
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 p-3 rounded-xl bg-[#050304] border border-rose-500/25">
                      <code
                        dir="ltr"
                        className="flex-1 text-xs sm:text-sm font-mono text-white px-2 py-1.5 break-all select-all"
                      >
                        {permanentKey
                          ? permanentKeyVisible
                            ? permanentKey
                            : permanentKeyMeta?.preview || `${permanentKey.slice(0, 12)}••••••••••••••••••••`
                          : 'جاري التحميل...'}
                      </code>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPermanentKeyVisible((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-zinc-200 cursor-pointer"
                        >
                          {permanentKeyVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          <span>{permanentKeyVisible ? 'إخفاء' : 'إظهار'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={!permanentKey}
                          onClick={handleCopyPermanentKey}
                          className="btn-crimson-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                        >
                          {keyCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{keyCopied ? 'تم النسخ' : 'نسخ المفتاح'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs text-zinc-400">
                      <span>
                        يُحفظ مشفراً في الخادم ولا يتم تدويره أو تغييره أبداً. يُرسل عبر ترويسة{' '}
                        <code dir="ltr" className="text-rose-300 font-mono">X-API-Key</code> لجميع نقاط{' '}
                        <code dir="ltr" className="text-zinc-200 font-mono">/api/android/*</code> و{' '}
                        <code dir="ltr" className="text-zinc-200 font-mono">/api/v3/*</code>.
                      </span>
                      {permanentKeyMeta?.createdAt ? (
                        <span className="font-mono-nums text-zinc-500">
                          أُنشئ: {new Date(permanentKeyMeta.createdAt).toLocaleDateString('ar-IQ')}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Bridge Config */}
                    <div className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-rose-400 flex items-center gap-2">
                        <Radio className="w-4 h-4" />
                        <span>إعدادات الاتصال والمزامنة الصامتة</span>
                      </h2>

                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <span className="text-xs sm:text-sm text-zinc-200">
                          تفعيل سيرفر المزامنة اللحظي للأندرويد (/api/android)
                        </span>
                        <input
                          type="checkbox"
                          checked={androidDraft.enabled}
                          onChange={(e) =>
                            setAndroidDraft({...androidDraft, enabled: e.target.checked})
                          }
                          className="w-5 h-5 accent-rose-600"
                        />
                      </label>

                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">معرف حزمة الأندرويد (Package Name)</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={androidDraft.packageName}
                          onChange={(e) =>
                            setAndroidDraft({...androidDraft, packageName: e.target.value})
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white font-mono"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label className="text-xs text-zinc-400">الحد الأدنى لإصدار التطبيق</label>
                          <input
                            type="number"
                            min={1}
                            value={androidDraft.minVersionCode}
                            onChange={(e) =>
                              setAndroidDraft({
                                ...androidDraft,
                                minVersionCode: Number(e.target.value) || 1,
                              })
                            }
                            className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white font-mono-nums"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs text-zinc-400">دورة المزامنة الاحتياطية (دقائق)</label>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={androidDraft.silentSyncIntervalMinutes}
                            onChange={(e) =>
                              setAndroidDraft({
                                ...androidDraft,
                                silentSyncIntervalMinutes: Number(e.target.value) || 1,
                              })
                            }
                            className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white font-mono-nums"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">رسالة المزامنة الصامتة بالتطبيق</label>
                        <input
                          type="text"
                          value={androidDraft.otaBanner || ''}
                          onChange={(e) =>
                            setAndroidDraft({...androidDraft, otaBanner: e.target.value})
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                        />
                      </div>
                    </div>

                    {/* Live SSE Stream Info & Sync Tester */}
                    <div className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-rose-400 flex items-center gap-2">
                        <Radio className="w-4 h-4" />
                        <span>البث اللحظي واختبار استجابة التطبيق</span>
                      </h2>

                      <div className="space-y-2 text-xs text-zinc-300">
                        <div className="p-3 rounded-xl bg-[#050304] border border-white/[0.07] space-y-1">
                          <p className="text-zinc-400">مسار البث اللحظي (SSE Live Stream)</p>
                          <p dir="ltr" className="font-mono text-rose-300 break-all">
                            {`${origin}/api/android/live?includeData=1`}
                          </p>
                        </div>
                        <div className="p-3 rounded-xl bg-[#050304] border border-white/[0.07] space-y-1">
                          <p className="text-zinc-400">مسار المزامنة الصامتة الكاملة</p>
                          <p dir="ltr" className="font-mono text-zinc-200 break-all">
                            {`${origin}/api/android/silent-sync`}
                          </p>
                        </div>
                      </div>

                      <div className="space-y-2.5 pt-1">
                        <button
                          type="button"
                          disabled={testingAndroidSync || !permanentKey}
                          onClick={handleTestAndroidSilentSync}
                          className="w-full min-h-[42px] rounded-xl bg-white/[0.07] hover:bg-rose-600/20 border border-white/10 hover:border-rose-500/40 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                        >
                          {testingAndroidSync ? 'جاري اختبار المزامنة...' : 'اختبار إرسال المحتوى بالمفتاح الدائم'}
                        </button>

                        {androidTestPreview && (
                          <div className="p-3 rounded-xl bg-[#050304] border border-emerald-500/35 text-xs text-zinc-300 font-mono-nums flex flex-wrap gap-3">
                            <span>الإصدار: #{androidTestPreview.revision}</span>
                            <span>· حلقات: {androidTestPreview.latestCount}</span>
                            <span>· أفلام: {androidTestPreview.moviesCount}</span>
                            <span>· مسلسلات: {androidTestPreview.seriesCount}</span>
                            <span>· أقسام مستوردة: {androidTestPreview.customSectionsCount}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Direct Android Project Files Download */}
                  <div className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-5 space-y-4">
                    <h2 className="text-sm sm:text-base font-bold text-white">
                      ملفات ربط الأندرويد الجاهزة والمحدثة تلقائياً
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {[
                        {
                          title: 'EilinMedia3PlayerActivity.kt',
                          desc: 'مشغل Jetpack Media3 1.11.2 الأصلي (ExoPlayer + MediaSession + ريموت TV كامل)',
                          href: `${origin}/api/android/sdk/EilinMedia3PlayerActivity.kt?download=1`,
                        },
                        {
                          title: 'EilinTvMainActivity.kt',
                          desc: 'واجهة Android TV / TV Box مع جسر EilinMedia3Bridge وربط الريموت الكامل',
                          href: `${origin}/api/android/sdk/EilinTvMainActivity.kt?download=1`,
                        },
                        {
                          title: 'build-media3-deps.gradle.kts',
                          desc: 'اعتمادات Gradle لأحدث نسخة رسمية من Jetpack Media3 1.11.2',
                          href: `${origin}/api/android/sdk/build-media3-deps.gradle.kts?download=1`,
                        },
                        {
                          title: 'AndroidManifest-TV-snippet.xml',
                          desc: 'إعدادات Leanback TV و TV Box والتشغيل التلقائي بالريموت',
                          href: `${origin}/api/android/sdk/AndroidManifest-TV-snippet.xml?download=1`,
                        },
                        {
                          title: 'EilinSilentSyncWorker.kt',
                          desc: 'مزامنة خلفية + مستمع SSE لحظي بمفتاح X-API-Key',
                          href: `${origin}/api/android/sdk/EilinSilentSyncWorker.kt?download=1`,
                        },
                        {
                          title: 'EilinApiClient.kt',
                          desc: 'عميل Retrofit + حزم البث والأقسام المخصصة',
                          href: `${origin}/api/v3/sdk/EilinApiClient.kt?download=1`,
                        },
                        {
                          title: 'eilin-android-config.json',
                          desc: 'إعدادات السيرفر، الشعارات، وإصدار Media3 1.11.2 بصيغة JSON',
                          href: `${origin}/api/android/sdk/eilin-android-config.json?download=1`,
                        },
                      ].map((f) => (
                        <a
                          key={f.title}
                          href={f.href}
                          download={f.title}
                          className="tv-focusable p-4 rounded-xl bg-[#050304] border border-white/[0.08] hover:border-rose-500/55 transition-all flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p dir="ltr" className="text-xs sm:text-sm font-bold text-rose-300 truncate">
                              {f.title}
                            </p>
                            <p className="text-xs text-zinc-400 mt-1">{f.desc}</p>
                          </div>
                          <Download className="w-4 h-4 text-zinc-300 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 5: APP INTEGRATION & HIDDEN API v2 PORTAL */}
              {activeTab === 'integration' && (
                <div className="space-y-6 animate-view-enter">
                  <ApiDocsView embedded permanentApiKey={permanentKey} />
                </div>
              )}

              {/* TAB 6: SECURITY */}
              {activeTab === 'security' && (
                <div className="space-y-6 animate-view-enter max-w-xl">
                  <h1 className="text-xl sm:text-2xl font-bold text-white border-b border-white/[0.07] pb-4">
                    إعدادات حساب الإدارة والأمان
                  </h1>
                  <form
                    onSubmit={handleChangePassword}
                    className="rounded-2xl bg-[#100608] border border-white/[0.07] p-5 space-y-4"
                  >
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-400">كلمة المرور الحالية</label>
                      <input
                        type="password"
                        required
                        value={currentPassInput}
                        onChange={(e) => setCurrentPassInput(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-400">اسم المستخدم الجديد</label>
                      <input
                        type="text"
                        required
                        value={newUserInput}
                        onChange={(e) => setNewUserInput(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-400">كلمة المرور الجديدة</label>
                      <input
                        type="password"
                        required
                        value={newPassInput}
                        onChange={(e) => setNewPassInput(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#050304] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-6 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white font-bold text-sm cursor-pointer"
                    >
                      تحديث بيانات الدخول
                    </button>
                  </form>
                </div>
              )}
            </>
          )
        )}
      </div>

      {previewIntroOpen && settingsDraft && (
        <CinematicIntro
          durationMs={settingsDraft.introDurationMs || 4200}
          siteName={settingsDraft.siteName || 'ايلين'}
          subtitle={settingsDraft.introSubtitle || 'عالم الدراما التركية'}
          ribbonText={settingsDraft.introRibbonText ?? 'عمل أصلي · جودة 4K HDR'}
          showRibbon={settingsDraft.introShowRibbon ?? true}
          showLogo={settingsDraft.introShowLogo ?? true}
          logoScale={settingsDraft.introLogoScale ?? 1}
          bgOverlayOpacity={settingsDraft.introBgOverlayOpacity ?? 0.72}
          videoOpacity={settingsDraft.introVideoOpacity ?? 0.72}
          backdropUrl={settingsDraft.introBackdropUrl}
          showDivider={settingsDraft.introShowDivider ?? true}
          showSkipButton={settingsDraft.introShowSkipButton ?? false}
          logoUrl={settingsDraft.logoUrl || EILIN_LOGO_URL}
          effect={settingsDraft.introEffect || 'crimson-burst'}
          textEffect={settingsDraft.introTextEffect || 'word-cascade'}
          titleEffect={settingsDraft.introTitleEffect || 'gold-shimmer'}
          glowColor={settingsDraft.introGlowColor || '#FF1E2D'}
          textSize={settingsDraft.introTextSize || 'md'}
          showFilmstrip={settingsDraft.introShowFilmstrip ?? true}
          videoUrl={settingsDraft.introVideoUrl || DEFAULT_INTRO_VIDEO_URL}
          onComplete={() => setPreviewIntroOpen(false)}
        />
      )}
    </div>
  );
}
