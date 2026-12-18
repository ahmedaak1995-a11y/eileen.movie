import {useCallback, useEffect, useState} from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Film,
  Globe,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Plus,
  Radio,
  RefreshCw,
  Save,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AdminSnapshot,
  AndroidBridgeSettings,
  CustomEpisodeEntry,
  CustomMediaEntry,
  CustomServerEntry,
  ExternalSourceConfig,
  ExternalSourceSection,
  MediaItem,
  MediaType,
  ResolvedStream,
  SiteSettings,
  WatchServer,
} from '../types.ts';
import {ApiDocsView} from './ApiDocsView.tsx';

interface AdminDashboardProps {
  onExitAdmin: () => void;
  onSettingsUpdated?: (settings: SiteSettings) => void;
  onCatalogMutated?: () => void;
}

type AdminTab =
  | 'overview'
  | 'settings'
  | 'catalog'
  | 'sources'
  | 'servers'
  | 'android'
  | 'integration'
  | 'security';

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
  system: {
    apiKeyProtected: boolean;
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

  // Android Silent Bridge State
  const [androidDraft, setAndroidDraft] = useState<AndroidBridgeSettings | null>(null);
  const [savingAndroid, setSavingAndroid] = useState(false);
  const [generatedAndroidToken, setGeneratedAndroidToken] = useState<string | null>(null);
  const [androidTestPreview, setAndroidTestPreview] = useState<{
    revision: number;
    latestCount: number;
    moviesCount: number;
    seriesCount: number;
    customSectionsCount: number;
  } | null>(null);
  const [testingAndroidSync, setTestingAndroidSync] = useState(false);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({kind, text});
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3500);
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashLoading(true);
    try {
      const res = await fetch('/api/admin/dashboard', {credentials: 'include'});
      if (res.status === 401) {
        setAuthenticated(false);
        return;
      }
      const data = (await res.json()) as DashboardResponse;
      if (data.ok) {
        setDashboard(data);
        setSettingsDraft(data.snapshot.settings);
        setAndroidDraft(data.snapshot.androidBridge);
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
    const payload = override || settingsDraft;
    if (!payload) return;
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
        setSettingsDraft(data.settings);
        setDashboard((prev) =>
          prev ? {...prev, snapshot: {...prev.snapshot, settings: data.settings}} : prev,
        );
        onSettingsUpdated?.(data.settings);
        showToast('ok', 'تم حفظ إعدادات المنصة بنجاح');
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
    try {
      const res = await fetch('/api/admin/sync', {method: 'POST', credentials: 'include'});
      const data = await res.json();
      if (data.ok) {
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
        setCuratedTitle('');
        setCuratedUrl('');
        setCuratedPoster('');
        showToast('ok', 'تم تثبيت العمل في المختارات');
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
      showToast('ok', 'تمت الإزالة من المختارات');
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
      setHideUrlInput('');
      showToast('ok', hidden ? 'تم إخفاء الرابط من المنصة' : 'تمت إعادة إظهار الرابط');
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
      setCustomTitle('');
      setCustomPoster('');
      setCustomWidePoster('');
      setCustomStory('');
      setCustomCast('');
      setCustomServerUrl('');
      showToast('ok', 'تمت إضافة العمل الحصري إلى المنصة وواجهة التطبيق');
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
      showToast('ok', 'تم حذف العمل المخصص');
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
        setInspectedSource(null);
        setSourceInspectUrl('');
        showToast('ok', 'تم اعتماد المصدر وجلب الأقسام مع منع التكرار');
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
        showToast('ok', !src.enabled ? 'تم تفعيل المصدر الخارجي' : 'تم إيقاف المصدر الخارجي');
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
        showToast('ok', 'تم حذف المصدر وأقسامه المستوردة');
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
        showToast('ok', 'تم حفظ إعدادات سيرفر الأندرويد الصامت');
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

  const handleRotateAndroidToken = async () => {
    try {
      const res = await fetch('/api/admin/android-bridge/rotate-token', {
        method: 'POST',
        credentials: 'include',
      });
      const data = await res.json();
      if (data.ok) {
        setGeneratedAndroidToken(data.token);
        setAndroidDraft(data.androidBridge);
        showToast('ok', 'تم توليد مفتاح ربط جديد — احفظه في تطبيق الأندرويد الآن');
        await loadDashboard();
      } else {
        showToast('err', 'تعذر توليد مفتاح الربط');
      }
    } catch {
      showToast('err', 'تعذر توليد مفتاح الربط');
    }
  };

  const handleTestAndroidSilentSync = async () => {
    setTestingAndroidSync(true);
    try {
      const headers: Record<string, string> = {};
      if (generatedAndroidToken) {
        headers['X-Android-Key'] = generatedAndroidToken;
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
        showToast('ok', 'سيرفر الأندرويد الصامت استجاب بنجاح');
      } else {
        showToast('err', data.error || 'تعذر اختبار المزامنة (تأكد من تمرير مفتاح الربط)');
      }
    } catch {
      showToast('err', 'تعذر الاتصال بسيرفر الأندرويد');
    } finally {
      setTestingAndroidSync(false);
    }
  };

  if (sessionLoading) {
    return (
      <div className="min-h-dvh bg-[#07080D] flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-2 border-amber-400/20 border-t-amber-400 animate-spin" />
      </div>
    );
  }

  // Hidden Login / First-Run Claim Gate
  if (!authenticated) {
    return (
      <div
        dir="rtl"
        className="min-h-dvh bg-[#07080D] text-[#F4F5F8] flex flex-col items-center justify-center p-4 sm:p-6"
      >
        <div className="w-full max-w-md rounded-3xl bg-[#10121B] border border-white/[0.08] p-6 sm:p-8 shadow-2xl space-y-6 animate-view-enter">
          <div className="flex items-center justify-between gap-3">
            <img
              src="/assets/eilin-logo-cutout.png"
              alt="ايلين"
              className="h-10 w-auto object-contain"
            />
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
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-amber-400">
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
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#07080D] border border-white/10 focus:border-amber-400 text-sm text-white focus:outline-none"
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
                className="w-full min-h-[44px] px-4 rounded-xl bg-[#07080D] border border-white/10 focus:border-amber-400 text-sm text-white focus:outline-none"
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
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-l from-rose-600 to-amber-500 hover:brightness-110 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer disabled:opacity-60"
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
    {id: 'settings', label: 'المنصة والانترو', icon: Settings},
    {id: 'catalog', label: 'المختارات والمحتوى', icon: Film},
    {id: 'sources', label: 'المصادر الخارجية', icon: Globe},
    {id: 'servers', label: 'السيرفرات والبث', icon: Server},
    {id: 'android', label: 'سيرفر الأندرويد الصامت', icon: Smartphone},
    {id: 'integration', label: 'ربط التطبيق و API', icon: Code2},
    {id: 'security', label: 'الحساب والأمان', icon: KeyRound},
  ];

  return (
    <div dir="rtl" className="min-h-dvh bg-[#07080D] text-[#F4F5F8] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 shrink-0 bg-[#0B0D15] border-b lg:border-b-0 lg:border-l border-white/[0.08] p-4 flex flex-col justify-between gap-6">
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/[0.07]">
            <div className="flex items-center gap-2.5">
              <img
                src="/assets/eilin-logo-cutout.png"
                alt="ايلين"
                className="h-8 w-auto object-contain"
              />
              <div>
                <p className="text-sm font-bold text-white">إدارة أيلين</p>
                <p className="text-[11px] text-amber-400 font-mono-nums">{adminUser}</p>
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
                      ? 'bg-gradient-to-l from-amber-500/20 to-rose-500/15 border border-amber-400/40 text-white'
                      : 'text-zinc-400 hover:text-white hover:bg-white/[0.04] border border-transparent'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-amber-400' : ''}`} />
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
            <div className="w-8 h-8 rounded-full border-2 border-amber-400/20 border-t-amber-400 animate-spin" />
          </div>
        ) : (
          dashboard && (
            <>
              {/* TAB 1: OVERVIEW */}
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
                      className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-l from-amber-500 to-rose-500 text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer"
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
                        className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-4 space-y-1"
                      >
                        <p className="text-xs text-zinc-400">{stat.label}</p>
                        <p className="text-2xl font-bold text-white font-mono-nums">{stat.val}</p>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-3">
                    <h2 className="text-sm sm:text-base font-bold text-white">حالة المنصة والربط</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                      <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                        <span className="text-zinc-400">المصدر الرئيسي</span>
                        <span dir="ltr" className="font-mono text-amber-300">
                          {dashboard.system.upstreamSource}
                        </span>
                      </div>
                      <div className="flex items-center justify-between py-2 border-b border-white/[0.06]">
                        <span className="text-zinc-400">حماية API التطبيقات</span>
                        <span className="text-zinc-200">
                          {dashboard.system.apiKeyProtected
                            ? 'مفعلة بمفتاح X-API-Key'
                            : 'قراءة عامة مفعلة'}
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
                      إعدادات المنصة والانترو والمشغل
                    </h1>
                    <button
                      type="button"
                      disabled={savingSettings}
                      onClick={() => handleSaveSettings()}
                      className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-l from-amber-500 to-rose-500 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-4 h-4" />
                      <span>{savingSettings ? 'جاري الحفظ...' : 'حفظ الإعدادات'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-amber-300">الهوية والسبلاش التفاعلي</h2>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">اسم المنصة</label>
                        <input
                          type="text"
                          value={settingsDraft.siteName}
                          onChange={(e) =>
                            setSettingsDraft({...settingsDraft, siteName: e.target.value})
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">النص الترحيبي داخل الانترو</label>
                        <input
                          type="text"
                          value={settingsDraft.introSubtitle}
                          onChange={(e) =>
                            setSettingsDraft({...settingsDraft, introSubtitle: e.target.value})
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                        />
                      </div>
                      <div className="flex items-center justify-between pt-2">
                        <span className="text-xs sm:text-sm text-zinc-200">
                          تفعيل الانترو السينمائي عند التشغيل
                        </span>
                        <input
                          type="checkbox"
                          checked={settingsDraft.introEnabled}
                          onChange={(e) =>
                            setSettingsDraft({...settingsDraft, introEnabled: e.target.checked})
                          }
                          className="w-5 h-5 accent-amber-400 cursor-pointer"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">
                          مدة الانترو (ثوانٍ):{' '}
                          <span className="font-mono-nums text-amber-300 font-bold">
                            {settingsDraft.introDurationMs / 1000}s
                          </span>
                        </label>
                        <input
                          type="range"
                          min={1600}
                          max={8000}
                          step={200}
                          value={settingsDraft.introDurationMs}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              introDurationMs: Number(e.target.value),
                            })
                          }
                          className="w-full accent-amber-400 cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-amber-300">إعدادات المشغل والمزامنة</h2>
                      <div className="flex items-center justify-between">
                        <span className="text-xs sm:text-sm text-zinc-200">
                          تشغيل الحلقة التالية تلقائياً عند الانتهاء
                        </span>
                        <input
                          type="checkbox"
                          checked={settingsDraft.autoPlayNextEpisode}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              autoPlayNextEpisode: e.target.checked,
                            })
                          }
                          className="w-5 h-5 accent-amber-400 cursor-pointer"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs sm:text-sm text-zinc-200">
                          إظهار شعار أيلين المتحرك داخل المشغل
                        </span>
                        <input
                          type="checkbox"
                          checked={settingsDraft.showPlayerWatermark}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              showPlayerWatermark: e.target.checked,
                            })
                          }
                          className="w-5 h-5 accent-amber-400 cursor-pointer"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">موقع الشعار في المشغل</label>
                        <select
                          value={settingsDraft.watermarkPosition}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              watermarkPosition:
                                e.target.value === 'top-left' ? 'top-left' : 'top-right',
                            })
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                        >
                          <option value="top-right">أعلى اليمين</option>
                          <option value="top-left">أعلى اليسار</option>
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs text-zinc-400">
                          تبديل شرائح الواجهة تلقائياً (مللي ثانية)
                        </label>
                        <input
                          type="number"
                          min={3000}
                          max={20000}
                          step={500}
                          value={settingsDraft.heroRotateMs}
                          onChange={(e) =>
                            setSettingsDraft({
                              ...settingsDraft,
                              heroRotateMs: Number(e.target.value) || 7000,
                            })
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white font-mono-nums"
                        />
                      </div>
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
                    className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4"
                  >
                    <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Plus className="w-4 h-4 text-amber-400" />
                      <span>إضافة فيلم / مسلسل / حلقة حصرية مباشرة</span>
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        placeholder="عنوان العمل..."
                        value={customTitle}
                        onChange={(e) => setCustomTitle(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <select
                        value={customType}
                        onChange={(e) => setCustomType(e.target.value as MediaType)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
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
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="url"
                        placeholder="رابط البوستر العمودي (HTTPS)"
                        value={customPoster}
                        onChange={(e) => setCustomPoster(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="url"
                        placeholder="رابط الغلاف العريض للواجهة (اختياري)"
                        value={customWidePoster}
                        onChange={(e) => setCustomWidePoster(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="text"
                        placeholder="طاقم العمل (مفصولاً بفاصلة)"
                        value={customCast}
                        onChange={(e) => setCustomCast(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                    </div>

                    <textarea
                      rows={2}
                      placeholder="القصة والوصف..."
                      value={customStory}
                      onChange={(e) => setCustomStory(e.target.value)}
                      className="w-full p-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-center">
                      {customType === 'series' && (
                        <input
                          type="text"
                          placeholder="اسم الحلقة الأولى"
                          value={customEpTitle}
                          onChange={(e) => setCustomEpTitle(e.target.value)}
                          className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                        />
                      )}
                      <input
                        type="text"
                        placeholder="اسم السيرفر"
                        value={customServerLabel}
                        onChange={(e) => setCustomServerLabel(e.target.value)}
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <select
                        value={customServerMode}
                        onChange={(e) =>
                          setCustomServerMode(e.target.value as 'hls' | 'mp4' | 'iframe')
                        }
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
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
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-zinc-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={customFeatured}
                          onChange={(e) => setCustomFeatured(e.target.checked)}
                          className="w-4 h-4 accent-amber-400"
                        />
                        <span>عرض في المختارات الرئيسية بالواجهة والتطبيق</span>
                      </label>
                      <button
                        type="submit"
                        className="min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-l from-rose-600 to-amber-500 text-white text-xs sm:text-sm font-bold cursor-pointer"
                      >
                        نشر العمل في المنصة
                      </button>
                    </div>
                  </form>

                  {/* Custom Media Table */}
                  {dashboard.snapshot.customMedia.length > 0 && (
                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-3">
                      <h2 className="text-sm font-bold text-amber-300">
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
                      className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-3"
                    >
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Sparkles className="w-4 h-4 text-amber-400" />
                        <span>تثبيت عمل في المختارات الرئيسية</span>
                      </h2>
                      <input
                        type="text"
                        required
                        placeholder="عنوان العمل"
                        value={curatedTitle}
                        onChange={(e) => setCuratedTitle(e.target.value)}
                        className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <input
                        type="url"
                        required
                        placeholder="رابط العمل من المصدر (https://qeseh.net/...)"
                        value={curatedUrl}
                        onChange={(e) => setCuratedUrl(e.target.value)}
                        className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="url"
                          placeholder="رابط البوستر"
                          value={curatedPoster}
                          onChange={(e) => setCuratedPoster(e.target.value)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                        />
                        <select
                          value={curatedType}
                          onChange={(e) => setCuratedType(e.target.value as MediaType)}
                          className="min-h-[40px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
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
                        className="w-full min-h-[40px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                      <button
                        type="submit"
                        className="w-full min-h-[42px] rounded-xl bg-amber-500 text-black font-bold text-xs sm:text-sm cursor-pointer"
                      >
                        تثبيت في المختارات
                      </button>
                    </form>

                    {/* Curated List & Hidden URLs */}
                    <div className="space-y-4">
                      <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-3">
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
                                className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#07080D] border border-white/[0.06]"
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

                      <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-3">
                        <h2 className="text-sm font-bold text-white">إخفاء روابط من الكتالوج</h2>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            placeholder="https://qeseh.net/..."
                            value={hideUrlInput}
                            onChange={(e) => setHideUrlInput(e.target.value)}
                            className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#07080D] border border-white/10 text-xs text-white"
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
                                className="flex items-center justify-between gap-2 text-xs text-zinc-400 bg-[#07080D] px-3 py-1.5 rounded-lg"
                              >
                                <span dir="ltr" className="truncate">
                                  {u}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleHidden(u, false)}
                                  className="text-amber-300 hover:underline shrink-0 cursor-pointer"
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
                    className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4"
                  >
                    <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                      <Globe className="w-4 h-4 text-amber-400" />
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
                        className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white focus:border-amber-400 focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={inspectingSource}
                        className="btn-cinema-primary min-h-[44px] px-6 rounded-xl bg-gradient-to-l from-amber-500 to-rose-500 text-white font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50 shrink-0"
                      >
                        {inspectingSource ? 'جاري فحص الموقع...' : 'فحص واستخراج الأقسام'}
                      </button>
                    </div>
                  </form>

                  {/* Discovered Sections & Preview */}
                  {inspectedSource && (
                    <div className="rounded-2xl bg-[#10121B] border border-amber-400/35 p-5 space-y-5 animate-view-enter">
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3">
                        <div className="space-y-1">
                          <label className="text-xs text-zinc-400 block">اسم المصدر في المنصة</label>
                          <input
                            type="text"
                            value={inspectedSource.name}
                            onChange={(e) =>
                              setInspectedSource({...inspectedSource, name: e.target.value})
                            }
                            className="min-h-[38px] px-3 rounded-lg bg-[#07080D] border border-white/15 text-sm font-bold text-white"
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
                        <h3 className="text-xs sm:text-sm font-bold text-amber-300">
                          الأقسام المستخرجة ({inspectedSource.sections.length})
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                          {inspectedSource.sections.map((sec, idx) => (
                            <div
                              key={sec.id}
                              className="p-3 rounded-xl bg-[#07080D] border border-white/[0.07] flex items-center justify-between gap-2"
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
                                  className="w-4 h-4 accent-amber-400 shrink-0"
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
                                className="min-h-[34px] px-2.5 rounded-lg bg-[#10121B] border border-white/10 text-xs text-amber-300 shrink-0"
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
                                className="rounded-xl bg-[#07080D] border border-white/[0.06] overflow-hidden"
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
                  <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="text-sm sm:text-base font-bold text-white">
                        المصادر المربوطة حالياً ({dashboard.snapshot.externalSources.length})
                      </h2>
                      <button
                        type="button"
                        onClick={handleForceSync}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-amber-300 cursor-pointer"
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
                            className="p-4 rounded-xl bg-[#07080D] border border-white/[0.07] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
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
                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-3">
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
                              className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-[#07080D] border border-white/[0.06]"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="font-mono-nums text-xs text-amber-400 w-5">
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

                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Search className="w-4 h-4 text-amber-400" />
                        <span>فحص سحب السيرفرات لأي حلقة أو فيلم</span>
                      </h2>
                      <form onSubmit={handleProbeServers} className="flex gap-2">
                        <input
                          type="url"
                          required
                          placeholder="https://qeseh.net/..."
                          value={probeUrl}
                          onChange={(e) => setProbeUrl(e.target.value)}
                          className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-xs sm:text-sm text-white"
                        />
                        <button
                          type="submit"
                          disabled={probing}
                          className="px-4 rounded-xl bg-amber-500 text-black font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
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
                                className="p-3 rounded-xl bg-[#07080D] border border-white/[0.06] space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-amber-300">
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

              {/* TAB 4.5: INTERNAL SILENT ANDROID SERVER BRIDGE */}
              {activeTab === 'android' && androidDraft && (
                <div className="space-y-6 animate-view-enter">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
                    <div>
                      <h1 className="text-xl sm:text-2xl font-bold text-white">
                        سيرفر الإرسال الصامت لتطبيق الأندرويد
                      </h1>
                      <p className="text-xs sm:text-sm text-zinc-400 mt-1">
                        سيرفر داخلي مدمج لإرسال المسلسلات، الأفلام، الحلقات، الشعارات، وحزم البث بصمت لتطبيق الأندرويد.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={savingAndroid}
                      onClick={() => handleSaveAndroidBridge()}
                      className="btn-cinema-primary inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-l from-amber-500 to-rose-500 text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-60"
                    >
                      <Save className="w-4 h-4" />
                      <span>{savingAndroid ? 'جاري الحفظ...' : 'حفظ إعدادات سيرفر الأندرويد'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                    {/* Bridge Config */}
                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                        <Radio className="w-4 h-4" />
                        <span>إعدادات الاتصال والمزامنة الصامتة</span>
                      </h2>

                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <span className="text-xs sm:text-sm text-zinc-200">
                          تفعيل سيرفر المزامنة الصامت للأندرويد (/api/android)
                        </span>
                        <input
                          type="checkbox"
                          checked={androidDraft.enabled}
                          onChange={(e) =>
                            setAndroidDraft({...androidDraft, enabled: e.target.checked})
                          }
                          className="w-5 h-5 accent-amber-400"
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
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white font-mono"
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
                            className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white font-mono-nums"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs text-zinc-400">دورة المزامنة الصامتة (دقائق)</label>
                          <input
                            type="number"
                            min={1}
                            max={60}
                            value={androidDraft.silentSyncIntervalMinutes}
                            onChange={(e) =>
                              setAndroidDraft({
                                ...androidDraft,
                                silentSyncIntervalMinutes: Number(e.target.value) || 2,
                              })
                            }
                            className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white font-mono-nums"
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
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                        />
                      </div>
                    </div>

                    {/* Token Security & Live Test */}
                    <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4">
                      <h2 className="text-sm font-bold text-amber-300 flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4" />
                        <span>أمان مفتاح الربط واختبار البث الصامت</span>
                      </h2>

                      <label className="flex items-center justify-between gap-3 cursor-pointer">
                        <span className="text-xs sm:text-sm text-zinc-200">
                          حماية سيرفر الأندرويد بمفتاح ربط (X-Android-Key)
                        </span>
                        <input
                          type="checkbox"
                          checked={androidDraft.requireToken}
                          onChange={(e) =>
                            setAndroidDraft({...androidDraft, requireToken: e.target.checked})
                          }
                          className="w-5 h-5 accent-amber-400"
                        />
                      </label>

                      <div className="p-3.5 rounded-xl bg-[#07080D] border border-white/[0.07] space-y-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-zinc-400">حالة مفتاح الربط:</span>
                          <span className="font-mono text-emerald-300">
                            {androidDraft.hasToken
                              ? `مفعل (${androidDraft.tokenPreview || 'محفوظ بصيغة مشفرة'})`
                              : 'لم يتم التوليد بعد'}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={handleRotateAndroidToken}
                          className="w-full min-h-[40px] rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-xs font-bold text-amber-200 cursor-pointer"
                        >
                          توليد / تجديد مفتاح الربط للأندرويد
                        </button>

                        {generatedAndroidToken && (
                          <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                            <p className="text-[11px] font-bold text-emerald-300">
                              انسخ المفتاح الآن — يظهر مرة واحدة فقط لحمايتك:
                            </p>
                            <div className="flex items-center gap-2">
                              <code dir="ltr" className="text-xs text-white font-mono break-all flex-1">
                                {generatedAndroidToken}
                              </code>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(generatedAndroidToken);
                                  showToast('ok', 'تم نسخ مفتاح الربط');
                                }}
                                className="p-1.5 rounded bg-white/10 hover:bg-white/20 text-white shrink-0 cursor-pointer"
                                aria-label="نسخ المفتاح"
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2.5 pt-1">
                        <button
                          type="button"
                          disabled={testingAndroidSync}
                          onClick={handleTestAndroidSilentSync}
                          className="w-full min-h-[42px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs sm:text-sm font-bold text-white cursor-pointer disabled:opacity-50"
                        >
                          {testingAndroidSync ? 'جاري اختبار المزامنة...' : 'اختبار إرسال المحتوى الصامت الآن'}
                        </button>

                        {androidTestPreview && (
                          <div className="p-3 rounded-xl bg-[#07080D] border border-emerald-500/30 text-xs text-zinc-300 font-mono-nums flex flex-wrap gap-3">
                            <span>الإصدار: {androidTestPreview.revision}</span>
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
                  <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4">
                    <h2 className="text-sm sm:text-base font-bold text-white">
                      ملفات ربط الأندرويد الجاهزة والمحدثة تلقائياً
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {[
                        {
                          title: 'EilinSilentSyncWorker.kt',
                          desc: 'مزامنة خلفية صامتة مع WorkManager',
                          href: `${origin}/api/android/sdk/EilinSilentSyncWorker.kt?download=1`,
                        },
                        {
                          title: 'EilinApiClient.kt',
                          desc: 'عميل Retrofit + حزم البث والأقسام المخصصة',
                          href: `${origin}/api/v2/sdk/EilinApiClient.kt?download=1`,
                        },
                        {
                          title: 'eilin-android-config.json',
                          desc: 'إعدادات السيرفر، الشعارات، والمشغل بصيغة JSON',
                          href: `${origin}/api/android/sdk/eilin-android-config.json?download=1`,
                        },
                      ].map((f) => (
                        <a
                          key={f.title}
                          href={f.href}
                          download={f.title}
                          className="p-4 rounded-xl bg-[#07080D] border border-white/[0.07] hover:border-amber-400/50 transition-all flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p dir="ltr" className="text-xs sm:text-sm font-bold text-amber-300 truncate">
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
                  <ApiDocsView embedded />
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
                    className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-5 space-y-4"
                  >
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-400">كلمة المرور الحالية</label>
                      <input
                        type="password"
                        required
                        value={currentPassInput}
                        onChange={(e) => setCurrentPassInput(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-400">اسم المستخدم الجديد</label>
                      <input
                        type="text"
                        required
                        value={newUserInput}
                        onChange={(e) => setNewUserInput(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs text-zinc-400">كلمة المرور الجديدة</label>
                      <input
                        type="password"
                        required
                        value={newPassInput}
                        onChange={(e) => setNewPassInput(e.target.value)}
                        className="w-full min-h-[42px] px-3.5 rounded-xl bg-[#07080D] border border-white/10 text-sm text-white"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-6 rounded-xl bg-gradient-to-l from-amber-500 to-rose-500 text-white font-bold text-sm cursor-pointer"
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
    </div>
  );
}
