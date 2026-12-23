import {useMemo, useState} from 'react';
import type {User} from 'firebase/auth';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Code2,
  Database,
  DownloadCloud,
  Globe,
  LogOut,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  UploadCloud,
  Users,
  XCircle,
} from 'lucide-react';
import type {AutomationJobId, AutomationJobStatus, AutomationLogEntry} from '../types.ts';

interface DatabaseAutomationTabProps {
  cloudUser: User | null;
  isCloudAdmin: boolean;
  adminEmailHint: string;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  jobs: AutomationJobStatus[];
  serverLogs: AutomationLogEntry[];
  cloudLogs: AutomationLogEntry[];
  collectionCounts: {
    curated: number;
    customMedia: number;
    externalSources: number;
    hiddenItems: number;
    cloudLogs: number;
    hasSiteConfig: boolean;
    hasAndroidConfig: boolean;
  };
  revision: number;
  liveAndroidClients: number;
  sseConnected: boolean;
  runningJobId: string | null;
  syncingDb: boolean;
  onRunJob: (jobId: AutomationJobId | 'all') => Promise<void>;
  onPushLocalToFirestore: () => Promise<void>;
  onHydrateServerFromFirestore: () => Promise<void>;
}

const JOB_META: Record<
  AutomationJobId,
  {label: string; icon: typeof Database; accent: string}
> = {
  upstream_sync: {
    label: 'سيرفر جلب المصدر الرئيسي',
    icon: RefreshCw,
    accent: 'text-rose-400',
  },
  external_sources: {
    label: 'سيكربت المصادر الخارجية',
    icon: Globe,
    accent: 'text-sky-400',
  },
  android_bridge: {
    label: 'سيرفر البث اللحظي للأندرويد',
    icon: Smartphone,
    accent: 'text-rose-400',
  },
  api_v4_gateway: {
    label: 'بوابة API v4.0.0 و SDK',
    icon: Code2,
    accent: 'text-rose-300',
  },
  api_v3_gateway: {
    label: 'بوابة API v3.0.0 (توافق)',
    icon: Code2,
    accent: 'text-violet-400',
  },
  firestore_sync: {
    label: 'مزامنة قاعدة Firestore الحقيقية',
    icon: Database,
    accent: 'text-emerald-400',
  },
  actor_index: {
    label: 'فهرس أعمال الممثلين التلقائي',
    icon: Users,
    accent: 'text-amber-300',
  },
};

function formatInterval(seconds: number): string {
  if (!seconds || seconds <= 0) return 'عند التغيير / لحظي';
  if (seconds < 60) return `كل ${seconds} ثانية`;
  const mins = Math.round(seconds / 60);
  if (mins === 1) return 'كل دقيقة';
  if (mins === 2) return 'كل دقيقتين';
  return `كل ${mins} دقائق`;
}

function formatTime(ts: number | null | undefined): string {
  if (!ts) return 'لم يعمل بعد';
  try {
    return new Date(ts).toLocaleTimeString('ar-IQ', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '—';
  }
}

export function DatabaseAutomationTab({
  cloudUser,
  isCloudAdmin,
  adminEmailHint,
  onSignInGoogle,
  onSignOutGoogle,
  jobs,
  serverLogs,
  cloudLogs,
  collectionCounts,
  revision,
  liveAndroidClients,
  sseConnected,
  runningJobId,
  syncingDb,
  onRunJob,
  onPushLocalToFirestore,
  onHydrateServerFromFirestore,
}: DatabaseAutomationTabProps) {
  const [logFilter, setLogFilter] = useState<'all' | 'server' | 'cloud'>('all');
  const [authBusy, setAuthBusy] = useState(false);

  const mergedLogs = useMemo(() => {
    const taggedServer = serverLogs.map((l) => ({...l, source: 'server' as const}));
    const taggedCloud = cloudLogs.map((l) => ({...l, source: 'cloud' as const}));
    let list =
      logFilter === 'server'
        ? taggedServer
        : logFilter === 'cloud'
          ? taggedCloud
          : [...taggedCloud, ...taggedServer];
    list = list.sort((a, b) => b.timestamp - a.timestamp).slice(0, 45);
    return list;
  }, [serverLogs, cloudLogs, logFilter]);

  const handleConnect = async () => {
    setAuthBusy(true);
    try {
      await onSignInGoogle();
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setAuthBusy(true);
    try {
      await onSignOutGoogle();
    } finally {
      setAuthBusy(false);
    }
  };

  const statusMeta = (job: AutomationJobStatus) => {
    if (job.running || runningJobId === job.id || runningJobId === 'all') {
      return {
        text: 'يعمل الآن',
        className: 'text-rose-300 bg-red-600/15 border-red-500/35',
        icon: RefreshCw,
        spin: true,
      };
    }
    if (job.lastStatus === 'ok') {
      return {
        text: 'سليم ومحدث',
        className: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/35',
        icon: CheckCircle2,
        spin: false,
      };
    }
    if (job.lastStatus === 'warn') {
      return {
        text: 'تحذير',
        className: 'text-rose-300 bg-red-600/15 border-red-500/35',
        icon: AlertTriangle,
        spin: false,
      };
    }
    if (job.lastStatus === 'error') {
      return {
        text: 'تعثر',
        className: 'text-rose-300 bg-rose-500/15 border-rose-500/35',
        icon: XCircle,
        spin: false,
      };
    }
    return {
      text: 'جاهز',
      className: 'text-zinc-300 bg-white/[0.06] border-white/10',
      icon: Activity,
      spin: false,
    };
  };

  return (
    <div className="space-y-6 animate-view-enter">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/[0.07] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2.5">
              <Database className="w-6 h-6 text-rose-400" />
              <span>قاعدة البيانات الحقيقية والتحديث التلقائي</span>
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                sseConnected
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-red-600/15 border-red-500/35 text-rose-300'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${sseConnected ? 'animate-pulse' : ''}`} />
              <span>{sseConnected ? 'البث المباشر متصل' : 'جاري إعادة الاتصال'}</span>
            </span>
          </div>
          <p className="text-xs sm:text-sm text-zinc-400">
            ربط لحظي ثنائي الاتجاه بين لوحة التحكم وقاعدة بيانات Firestore الحقيقية مع أتمتة كاملة لجميع سيرفرات الجلب والإرسال.
          </p>
        </div>

        <button
          type="button"
          disabled={runningJobId !== null}
          onClick={() => void onRunJob('all')}
          className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] hover:brightness-110 text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${runningJobId === 'all' ? 'animate-spin' : ''}`} />
          <span>{runningJobId === 'all' ? 'جاري تحديث الكل...' : 'تحديث كل السيرفرات والسيكربتات'}</span>
        </button>
      </div>

      {/* Real Firestore Connection Card */}
      <div
        className={`rounded-2xl border p-5 space-y-4 ${
          isCloudAdmin
            ? 'bg-[#09120E] border-emerald-500/35'
            : 'bg-[#120A0C] border-red-500/35'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 border ${
                isCloudAdmin
                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
                  : 'bg-red-600/15 border-red-500/35 text-rose-300'
              }`}
            >
              {isCloudAdmin ? <Cloud className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-white">
                  {isCloudAdmin
                    ? 'متصل بقاعدة بيانات Firestore الحقيقية'
                    : 'بانتظار ربط حساب الإدارة السحابي'}
                </h2>
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-300 font-mono-nums">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>إصدار البيانات #{revision}</span>
                </span>
              </div>
              <p className="text-xs text-zinc-300/90 leading-relaxed">
                {isCloudAdmin ? (
                  <>
                    تم التوثيق بالحساب الإداري المعتمد{' '}
                    <span dir="ltr" className="font-mono text-emerald-300 font-semibold">
                      {cloudUser?.email}
                    </span>
                    . جميع التعديلات تُحفظ فوراً في السحابة وتنعكس على المنصة والسيرفر وتطبيق الأندرويد.
                  </>
                ) : cloudUser ? (
                  <>
                    الحساب الحالي{' '}
                    <span dir="ltr" className="font-mono text-rose-300">
                      {cloudUser.email}
                    </span>{' '}
                    لا يملك صلاحية الكتابة الإدارية. سجّل الدخول بحساب{' '}
                    <span dir="ltr" className="font-mono text-white">
                      {adminEmailHint}
                    </span>{' '}
                    لتفعيل المزامنة السحابية الكاملة.
                  </>
                ) : (
                  <>
                    سجّل الدخول بحساب Google المعتمد للإدارة{' '}
                    <span dir="ltr" className="font-mono text-rose-300">
                      {adminEmailHint}
                    </span>{' '}
                    لتفعيل القراءة والكتابة المباشرة في قاعدة بيانات Firestore ومزامنتها لحظياً مع السيرفر.
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isCloudAdmin ? (
              <>
                <button
                  type="button"
                  disabled={syncingDb}
                  onClick={() => void onPushLocalToFirestore()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/35 border border-emerald-500/40 text-xs font-bold text-emerald-100 cursor-pointer disabled:opacity-60"
                >
                  <UploadCloud className="w-4 h-4" />
                  <span>{syncingDb ? 'جاري المزامنة...' : 'رفع بيانات الخادم إلى Firestore'}</span>
                </button>
                <button
                  type="button"
                  disabled={syncingDb}
                  onClick={() => void onHydrateServerFromFirestore()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/15 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                >
                  <DownloadCloud className="w-4 h-4" />
                  <span>تحديث الخادم من القاعدة</span>
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs font-semibold text-rose-200 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>فصل</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleConnect()}
                className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-500 hover:brightness-110 text-xs sm:text-sm font-bold text-white shadow-lg cursor-pointer disabled:opacity-60"
              >
                <Cloud className="w-4 h-4" />
                <span>{authBusy ? 'جاري الاتصال...' : 'ربط حساب الإدارة السحابي (Google)'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/[0.07] text-[11px] sm:text-xs text-zinc-400">
          <span>
            ملاحظة أمان: مفتاح الربط الدائم (<code dir="ltr" className="font-mono text-rose-300">X-API-Key</code>) وكلمات المرور لا تُخزَّن في Firestore أبداً وتبقى مشفرة على الخادم فقط.
          </span>
          <span className="font-mono-nums text-zinc-200">
            أجهزة الأندرويد المتصلة لحظياً: <strong className="text-rose-300">{liveAndroidClients}</strong>
          </span>
        </div>
      </div>

      {/* Real Firestore Collections KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          {
            label: 'إعدادات المنصة',
            value: collectionCounts.hasSiteConfig ? 'مزامنة' : 'انتظار',
            sub: 'config/site',
          },
          {
            label: 'إعدادات الأندرويد',
            value: collectionCounts.hasAndroidConfig ? 'مزامنة' : 'انتظار',
            sub: 'config/android',
          },
          {label: 'المختارات المثبتة', value: String(collectionCounts.curated), sub: 'curated'},
          {label: 'الأعمال الحصرية', value: String(collectionCounts.customMedia), sub: 'customMedia'},
          {
            label: 'المصادر الخارجية',
            value: String(collectionCounts.externalSources),
            sub: 'externalSources',
          },
          {label: 'العناصر المخفية', value: String(collectionCounts.hiddenItems), sub: 'hiddenItems'},
        ].map((card) => (
          <div
            key={card.sub}
            className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-4 space-y-1"
          >
            <p className="text-[11px] text-zinc-400">{card.label}</p>
            <p className="text-xl font-extrabold text-white font-mono-nums">{card.value}</p>
            <p dir="ltr" className="text-[10px] font-mono text-zinc-500 text-right truncate">
              {card.sub}
            </p>
          </div>
        ))}
      </div>

      {/* Automation Scripts & Servers Grid */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <Activity className="w-4 h-4 text-rose-400" />
            <span>حالة سيكربتات وسيرفرات الجلب والإرسال التلقائي</span>
          </h2>
          <span className="text-xs text-zinc-400">
            تعمل تلقائياً في الخلفية وتحدّث المنصة وتطبيق الأندرويد بشكل صامت
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {jobs.map((job) => {
            const meta = JOB_META[job.id] || {
              label: job.name,
              icon: Activity,
              accent: 'text-zinc-300',
            };
            const Icon = meta.icon;
            const st = statusMeta(job);
            const StatusIcon = st.icon;
            const isFirestore = job.id === 'firestore_sync';
            const disabledRun =
              runningJobId !== null || syncingDb || (isFirestore && !isCloudAdmin);

            return (
              <div
                key={job.id}
                className="rounded-2xl bg-[#10080A] border border-white/[0.08] hover:border-rose-500/35 transition-colors p-4 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center shrink-0">
                        <Icon className={`w-4 h-4 ${meta.accent}`} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">{meta.label}</p>
                        <p className="text-[11px] text-zinc-400 font-mono-nums">
                          {formatInterval(job.intervalSeconds)}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold shrink-0 ${st.className}`}
                    >
                      <StatusIcon className={`w-3 h-3 ${st.spin ? 'animate-spin' : ''}`} />
                      <span>{st.text}</span>
                    </span>
                  </div>

                  <p className="text-xs text-zinc-300 leading-relaxed min-h-[36px]">
                    {job.lastSummary || job.description}
                  </p>
                </div>

                <div className="space-y-3 pt-3 border-t border-white/[0.06]">
                  <div className="grid grid-cols-3 gap-2 text-[11px] text-zinc-400 font-mono-nums">
                    <div>
                      <p className="text-zinc-500">آخر تشغيل</p>
                      <p className="text-zinc-200 font-semibold">{formatTime(job.lastRunAt)}</p>
                    </div>
                    <div>
                      <p className="text-zinc-500">المدة</p>
                      <p className="text-zinc-200 font-semibold">{job.durationMs} ms</p>
                    </div>
                    <div>
                      <p className="text-zinc-500">التشغيلات</p>
                      <p className="text-zinc-200 font-semibold">{job.runCount}</p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={disabledRun}
                    onClick={() =>
                      isFirestore ? void onHydrateServerFromFirestore() : void onRunJob(job.id)
                    }
                    className="w-full min-h-[38px] rounded-xl bg-white/[0.06] hover:bg-rose-600/25 border border-white/10 hover:border-rose-500/45 text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>
                      {isFirestore
                        ? isCloudAdmin
                          ? 'مزامنة القاعدة الآن'
                          : 'اربط حساب الإدارة أولاً'
                        : runningJobId === job.id
                          ? 'جاري التشغيل...'
                          : 'تشغيل الآن'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Merged Live & Persistent Automation Logs */}
      <div className="rounded-2xl bg-[#10080A] border border-white/[0.08] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white">
              سجل التحديثات التلقائية والسحابية المباشر
            </h2>
            <p className="text-xs text-zinc-400">
              يعرض آخر عمليات الجلب والإرسال من الخادم مباشرة وسجل Firestore الدائم ({collectionCounts.cloudLogs} سجل محفوظ)
            </p>
          </div>
          <div className="flex items-center gap-1.5 bg-[#050304] p-1 rounded-xl border border-white/[0.08]">
            {(
              [
                {id: 'all', label: 'الكل'},
                {id: 'server', label: 'الخادم المباشر'},
                {id: 'cloud', label: 'Firestore الدائم'},
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLogFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  logFilter === opt.id
                    ? 'bg-rose-600/30 text-white border border-rose-500/40'
                    : 'text-zinc-400 hover:text-white border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {mergedLogs.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-500 border border-dashed border-white/10 rounded-xl">
            لا توجد سجلات بعد — اضغط &laquo;تحديث كل السيرفرات والسيكربتات&raquo; لبدء أول دورة تحديث فورية.
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06] max-h-[380px] overflow-y-auto pl-1">
            {mergedLogs.map((log) => {
              const meta = JOB_META[log.jobId] || {
                label: log.jobId,
                icon: Activity,
                accent: 'text-zinc-400',
              };
              const isErr = log.status === 'error';
              const isWarn = log.status === 'warn';
              return (
                <div
                  key={`${log.source}-${log.id}`}
                  className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {isErr ? (
                      <XCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`font-bold ${meta.accent}`}>{meta.label}</span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${
                            log.source === 'cloud'
                              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                              : 'bg-white/[0.05] border-white/10 text-zinc-300'
                          }`}
                        >
                          {log.source === 'cloud' ? 'سحابي Firestore' : 'خادم لحظي'}
                        </span>
                      </div>
                      <p className="text-zinc-300 mt-0.5 break-words">{log.summary}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 font-mono-nums text-[11px] text-zinc-400 shrink-0">
                    <span>{log.durationMs} ms</span>
                    <span>{formatTime(log.timestamp)}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
