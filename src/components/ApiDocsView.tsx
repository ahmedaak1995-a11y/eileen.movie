import {useCallback, useEffect, useState} from 'react';
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  KeyRound,
  Play,
  Terminal,
} from 'lucide-react';

interface ApiDocsViewProps {
  onBack?: () => void;
  embedded?: boolean;
  permanentApiKey?: string;
}

interface EndpointDef {
  id: string;
  method: 'GET';
  path: string;
  title: string;
  description: string;
  samplePath: string;
}

type CodeLang = 'flutter' | 'kotlin' | 'swift' | 'js';

export function ApiDocsView({onBack, embedded = false, permanentApiKey = ''}: ApiDocsViewProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const baseUrl = `${origin}/api/v4`;

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sampleSeriesId, setSampleSeriesId] = useState<string>('');
  const [sampleWatchId, setSampleWatchId] = useState<string>('');
  const [activeEndpointId, setActiveEndpointId] = useState<string>('bootstrap');
  const [testUrl, setTestUrl] = useState<string>('/api/v4/bootstrap');
  const [testApiKey, setTestApiKey] = useState<string>(permanentApiKey);
  const [testLoading, setTestLoading] = useState(false);
  const [testResponse, setTestResponse] = useState<string>('');
  const [testStatus, setTestStatus] = useState<number | null>(null);
  const [codeLang, setCodeLang] = useState<CodeLang>('kotlin');

  useEffect(() => {
    if (permanentApiKey) {
      setTestApiKey(permanentApiKey);
    }
  }, [permanentApiKey]);

  useEffect(() => {
    let active = true;
    const headers: Record<string, string> = {};
    if (testApiKey.trim()) headers['X-API-Key'] = testApiKey.trim();

    fetch('/api/v4/home', {headers})
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!active || !json?.ok || !json?.data) return;
        const firstSeries = json.data.allSeries?.[0];
        const firstEpisode = json.data.latestEpisodes?.[0];
        if (firstSeries?.id) setSampleSeriesId(firstSeries.id);
        if (firstEpisode?.id) setSampleWatchId(firstEpisode.id);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [testApiKey]);

  const endpoints: EndpointDef[] = [
    {
      id: 'bootstrap',
      method: 'GET',
      path: '/bootstrap',
      title: 'إقلاع التطبيق في طلب واحد (v3)',
      description: 'يجلب إعدادات المنصة والشعار ومؤثرات المشغل + محتوى الصفحة الرئيسية بالكامل في طلب واحد.',
      samplePath: '/bootstrap',
    },
    {
      id: 'config',
      method: 'GET',
      path: '/config',
      title: 'إعدادات التطبيق والهوية البصرية',
      description: 'يعيد الشعار، خلفية السبلاش، إعدادات المشغل والانترو، وروابط ملفات الربط.',
      samplePath: '/config',
    },
    {
      id: 'home',
      method: 'GET',
      path: '/home',
      title: 'الصفحة الرئيسية الكاملة',
      description: 'يعيد المختارات اليومية، أحدث الحلقات، الأفلام، جميع المسلسلات، والأرشيف.',
      samplePath: '/home',
    },
    {
      id: 'library',
      method: 'GET',
      path: '/library',
      title: 'المكتبة الشاملة للتطبيق + الشعارات',
      description: 'يعيد كل المسلسلات والأفلام والحلقات المضافة + إعدادات المشغل والشعار واللوغو ورقم التحديث.',
      samplePath: '/library',
    },
    {
      id: 'featured',
      method: 'GET',
      path: '/featured',
      title: 'المختارات اليومية',
      description: 'يعيد الأعمال المختارة المتجددة يومياً مع البوسترات العريضة.',
      samplePath: '/featured',
    },
    {
      id: 'categories',
      method: 'GET',
      path: '/categories',
      title: 'قائمة الأقسام',
      description: 'يعيد الأقسام الرئيسية مع الوصف وصورة الغلاف وروابطها.',
      samplePath: '/categories',
    },
    {
      id: 'catalog',
      method: 'GET',
      path: '/catalog/{category}?page=1',
      title: 'تصفح الأقسام والصفحات',
      description: 'الأقسام المدعومة: latest, series, movies, archive مع pagination كامل.',
      samplePath: '/catalog/latest?page=1',
    },
    {
      id: 'series',
      method: 'GET',
      path: '/series/{id}',
      title: 'تفاصيل المسلسل والحلقات (1 ← N)',
      description: 'يعيد القصة، طاقم العمل، الغلاف الآمن، وجميع الحلقات مرتبة تصاعدياً من الحلقة الأولى.',
      samplePath: sampleSeriesId ? `/series/${sampleSeriesId}` : '/series?page=1',
    },
    {
      id: 'watch',
      method: 'GET',
      path: '/watch/{id}?includeStreams=1',
      title: 'بيانات المشاهدة والحلقة التالية',
      description: 'يعيد بيانات الحلقة/الفيلم، الحلقة السابقة والتالية، وروابط البث المباشر بدون إعلانات.',
      samplePath: sampleWatchId ? `/watch/${sampleWatchId}?includeStreams=1` : '/home',
    },
    {
      id: 'stream',
      method: 'GET',
      path: '/stream/{id}',
      title: 'روابط البث الموحدة (HLS / MP4 + Headers)',
      description: 'يعيد أفضل بث مباشر bestDirectStream واحتياطي التضمين embedFallback وترويسات التشغيل.',
      samplePath: sampleWatchId ? `/stream/${sampleWatchId}` : '/home',
    },
    {
      id: 'search',
      method: 'GET',
      path: '/search?q={query}',
      title: 'البحث في المكتبة',
      description: 'بحث مباشر في المسلسلات والأفلام التركية بالاسم.',
      samplePath: '/search?q=%D8%AD%D9%84%D9%85',
    },
    {
      id: 'sync',
      method: 'GET',
      path: '/sync',
      title: 'مزامنة سريعة (ETag)',
      description: 'نقطة موحدة لمزامنة محتوى التطبيق بالكامل مع دعم ETag لتقليل استهلاك البيانات.',
      samplePath: '/sync',
    },
    {
      id: 'health',
      method: 'GET',
      path: '/health',
      title: 'فحص حالة واتصال الـ API',
      description: 'يعيد حالة الخادم وإصدار v4.0.0 ومدة التشغيل للتحقق الفوري من الاتصال.',
      samplePath: '/health',
    },
  ];

  const handleCopy = useCallback(async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard blocked in restricted context
    }
  }, []);

  const runLiveTest = useCallback(
    async (ep: EndpointDef) => {
      const path = `/api/v4${ep.samplePath}`;
      setActiveEndpointId(ep.id);
      setTestUrl(path);
      setTestLoading(true);
      setTestStatus(null);
      try {
        const headers: Record<string, string> = {};
        if (testApiKey.trim()) headers['X-API-Key'] = testApiKey.trim();
        const res = await fetch(path, {headers});
        setTestStatus(res.status);
        const data = await res.json();
        setTestResponse(JSON.stringify(data, null, 2));
      } catch (err) {
        setTestResponse(err instanceof Error ? err.message : 'تعذر الاتصال بنقطة الـ API');
      } finally {
        setTestLoading(false);
      }
    },
    [testApiKey],
  );

  useEffect(() => {
    if (testApiKey.trim()) {
      void runLiveTest(endpoints[0]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testApiKey]);

  const snippets: Record<CodeLang, {label: string; code: string}> = {
    flutter: {
      label: 'Flutter / Dart',
      code: `import 'dart:convert';
import 'package:http/http.dart' as http;

class EilinApiV3 {
  static const baseUrl = '${baseUrl}';

  static Future<Map<String, dynamic>> bootstrap({String? apiKey}) async {
    final res = await http.get(
      Uri.parse('\$baseUrl/bootstrap'),
      headers: {if (apiKey != null) 'X-API-Key': apiKey},
    ).timeout(const Duration(seconds: 15));
    return jsonDecode(utf8.decode(res.bodyBytes))['data'];
  }

  static Future<String?> getBestStreamUrl(String itemId, {String? apiKey}) async {
    final res = await http.get(
      Uri.parse('\$baseUrl/stream/\$itemId'),
      headers: {if (apiKey != null) 'X-API-Key': apiKey},
    ).timeout(const Duration(seconds: 15));
    final data = jsonDecode(utf8.decode(res.bodyBytes))['data'];
    return data['bestDirectStream']?['playbackUrl'] ?? data['primary']?['playbackUrl'];
  }
}`,
    },
    kotlin: {
      label: 'Android & TV (Kotlin)',
      code: `// Retrofit / OkHttp Base URL (Latest v3): "${baseUrl}/"
interface EilinApiService {
    @GET("bootstrap")
    suspend fun bootstrap(): ApiEnvelope<BootstrapDto>

    @GET("home")
    suspend fun getHome(): ApiEnvelope<HomeDataDto>

    @GET("catalog/{category}")
    suspend fun getCatalog(
        @Path("category") category: String,
        @Query("page") page: Int = 1
    ): ApiEnvelope<CatalogData>

    @GET("series/{id}")
    suspend fun getSeries(@Path("id") id: String): ApiEnvelope<SeriesDetailDto>

    @GET("stream/{id}")
    suspend fun getStream(@Path("id") id: String): ApiEnvelope<StreamBundleDto>
}`,
    },
    swift: {
      label: 'iOS / tvOS (Swift)',
      code: `struct EilinAPIv3 {
    static let baseURL = URL(string: "${baseUrl}")!

    static func bootstrap() async throws -> Data {
        let url = baseURL.appendingPathComponent("bootstrap")
        let (data, _) = try await URLSession.shared.data(from: url)
        return data
    }

    static func fetchStreamURL(itemId: String) async throws -> Data {
        let url = baseURL.appendingPathComponent("stream/\\(itemId)")
        let (data, _) = try await URLSession.shared.data(from: url)
        return data
    }
}`,
    },
    js: {
      label: 'JS / React Native',
      code: `const EILIN_API_V3 = '${baseUrl}';

export async function bootstrapEilinApp() {
  const res = await fetch(\`\${EILIN_API_V3}/bootstrap\`);
  const {data} = await res.json();
  return data;
}

export async function fetchPlaybackStream(id) {
  const res = await fetch(\`\${EILIN_API_V3}/stream/\${id}\`);
  const {data} = await res.json();
  return data.bestDirectStream?.playbackUrl ?? data.primary?.playbackUrl ?? null;
}`,
    },
  };

  return (
    <div
      className={
        embedded
          ? 'space-y-6 animate-view-enter'
          : 'max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 py-8 sm:py-10 space-y-8 animate-view-enter'
      }
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-white/[0.08]">
        <div className="space-y-2">
          {!embedded && onBack && (
            <button
              type="button"
              onClick={onBack}
              className="tv-focusable inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-zinc-200 text-xs sm:text-sm cursor-pointer mb-2"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة للمنصة</span>
            </button>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <span className="w-1.5 h-8 rounded-full bg-gradient-to-b from-[#FF1E2D] to-[#99000C]" />
            <h1 className="text-xl sm:text-2xl font-extrabold text-white">
              بوابة الربط السرية · Eilin API v3.0
            </h1>
            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
              OpenAPI 3.1.1 · X-API-Key دائم · بث لحظي SSE
            </span>
          </div>
          <p className="text-xs sm:text-sm text-zinc-300 max-w-2xl">
            مخفية حصراً داخل لوحة التحكم؛ محمية بمفتاح <span dir="ltr" className="font-mono text-rose-300">X-API-Key</span> واحد دائم غير قابل للتغيير وتوفر بثاً لحظياً عبر <span dir="ltr" className="font-mono text-zinc-200">/api/android/live</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href="/api/v3/openapi.json"
            target="_blank"
            rel="noopener noreferrer"
            className="tv-focusable inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-100 text-xs sm:text-sm font-medium"
          >
            <ExternalLink className="w-4 h-4 text-rose-400" />
            <span>OpenAPI 3.1.1 (v3 JSON)</span>
          </a>
        </div>
      </div>

      {/* Base URL Bar + Permanent Key Tester */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 rounded-2xl bg-[#10080A] border border-white/[0.08] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <span className="text-xs font-semibold text-rose-400">
              رابط الأساس المحدّث (API v4.0.0 Base URL)
            </span>
            <p dir="ltr" className="font-mono text-sm sm:text-base text-white truncate select-all">
              {baseUrl}
            </p>
            <p className="text-[11px] text-zinc-500">
              يدعم RFC 9457 للأخطاء و<code dir="ltr">Server-Timing</code> و<code dir="ltr">X-Request-Id</code>، بينما <code dir="ltr">/api/v3</code> و<code dir="ltr">/api/v2</code> و<code dir="ltr">/api/v1</code> يعملون بالتوازي دون انقطاع.
            </p>
          </div>
          <button
            type="button"
            onClick={() => handleCopy('base-url', baseUrl)}
            className="btn-crimson-primary tv-focusable shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer"
          >
            {copiedId === 'base-url' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedId === 'base-url' ? 'تم النسخ' : 'نسخ رابط API v4'}</span>
          </button>
        </div>

        <div className="xl:col-span-4 rounded-2xl bg-[#10080A] border border-rose-500/25 p-4 sm:p-5 space-y-2">
          <label className="text-xs font-semibold text-zinc-200 flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-rose-400" />
            <span>مفتاح X-API-Key الدائم للاختبار</span>
          </label>
          <input
            type="password"
            dir="ltr"
            value={testApiKey}
            onChange={(e) => setTestApiKey(e.target.value)}
            placeholder="يُعبّأ تلقائياً من لوحة التحكم"
            className="w-full px-3 py-2 rounded-xl bg-[#050304] border border-white/10 text-xs text-white focus:border-rose-500/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Ready-to-Download App Integration Files */}
      <div className="rounded-2xl bg-[#100608] border border-white/[0.08] p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm sm:text-base font-bold text-white">
          <FileCode2 className="w-4 h-4 text-rose-400" />
          <span>ملفات الربط الجاهزة للتطبيق — الإصدار الرابع (SDK v4.0.0)</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-2.5">
          {[
            {id: 'eilin-app-config.json', label: 'ملف الإعدادات الشامل', sub: 'eilin-app-config.json'},
            {id: 'eilin-client.ts', label: 'TypeScript / RN', sub: 'eilin-client.ts'},
            {id: 'eilin_api_client.dart', label: 'Flutter / Dart', sub: 'eilin_api_client.dart'},
            {id: 'EilinApiClient.kt', label: 'Android & TV', sub: 'EilinApiClient.kt'},
            {id: 'EilinAPIClient.swift', label: 'iOS / tvOS', sub: 'EilinAPIClient.swift'},
            {id: 'integration-guide.md', label: 'دليل الربط الكامل', sub: 'integration-guide.md'},
          ].map((file) => (
            <a
              key={file.id}
              href={`/api/v3/sdk/${file.id}?download=1`}
              download={file.id}
              className="tv-focusable flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-white/[0.04] hover:bg-red-600/15 border border-white/10 hover:border-red-500/45 transition-colors"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-white truncate">{file.label}</p>
                <p dir="ltr" className="text-[11px] font-mono text-zinc-400 truncate">
                  {file.sub}
                </p>
              </div>
              <Download className="w-4 h-4 text-rose-400 shrink-0" />
            </a>
          ))}
        </div>
      </div>

      {/* Endpoints + Live Console Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-2.5">
          <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 mb-3">
            <Terminal className="w-4 h-4 text-rose-400" />
            <span>نقاط النهاية (Endpoints v3)</span>
          </h2>
          {endpoints.map((ep) => {
            const isActive = ep.id === activeEndpointId;
            return (
              <div
                key={ep.id}
                className={`rounded-2xl border p-3.5 sm:p-4 transition-all ${
                  isActive
                    ? 'bg-gradient-to-l from-[#E50914]/15 to-[#7A0008]/10 border-red-500/50'
                    : 'bg-[#100608] border-white/[0.07] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0" dir="ltr">
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 font-mono text-[11px] font-bold">
                      {ep.method}
                    </span>
                    <code className="font-mono text-xs sm:text-sm text-white truncate">
                      {ep.path}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void runLiveTest(ep)}
                    className="tv-focusable shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-red-600 hover:text-white text-zinc-100 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    <span>تجربة</span>
                  </button>
                </div>
                <p className="text-xs sm:text-sm font-semibold text-zinc-100">{ep.title}</p>
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{ep.description}</p>
              </div>
            );
          })}
        </div>

        {/* Live JSON Output + SDK Snippets */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-2xl bg-[#0B0D14] border border-white/[0.09] overflow-hidden">
            <div className="px-4 py-3 bg-[#121521] border-b border-white/[0.07] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0" dir="ltr">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    testStatus && testStatus < 400 ? 'bg-emerald-400' : 'bg-red-500'
                  }`}
                />
                <code className="font-mono text-xs text-zinc-200 truncate">{testUrl}</code>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {testStatus !== null && (
                  <span
                    className={`font-mono text-[11px] px-2 py-0.5 rounded ${
                      testStatus < 400
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    HTTP {testStatus}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleCopy('live-json', testResponse)}
                  className="tv-focusable inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs cursor-pointer"
                >
                  {copiedId === 'live-json' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>نسخ</span>
                </button>
              </div>
            </div>
            <pre
              dir="ltr"
              className="p-4 text-xs font-mono text-zinc-200 overflow-auto max-h-[380px] leading-relaxed"
            >
              {testLoading ? 'Loading live API v3 response...' : testResponse}
            </pre>
          </div>

          {/* SDK Integration Snippets */}
          <div className="rounded-2xl bg-[#0B0D14] border border-white/[0.09] overflow-hidden">
            <div className="px-4 py-3 bg-[#121521] border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Code2 className="w-4 h-4 text-rose-400" />
                <span>أمثلة الربط السريع بتطبيقك (v3)</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(Object.keys(snippets) as CodeLang[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setCodeLang(lang)}
                    className={`tv-focusable px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      codeLang === lang
                        ? 'bg-red-600 text-white font-bold'
                        : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
                    }`}
                  >
                    {snippets[lang].label}
                  </button>
                ))}
              </div>
            </div>
            <div className="relative">
              <button
                type="button"
                onClick={() => handleCopy('sdk-code', snippets[codeLang].code)}
                className="tv-focusable absolute top-3 right-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/[0.08] hover:bg-white/[0.16] text-zinc-200 text-xs cursor-pointer"
              >
                {copiedId === 'sdk-code' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>نسخ الكود</span>
              </button>
              <pre
                dir="ltr"
                className="p-4 pt-12 text-xs font-mono text-rose-100/90 overflow-x-auto leading-relaxed"
              >
                {snippets[codeLang].code}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
