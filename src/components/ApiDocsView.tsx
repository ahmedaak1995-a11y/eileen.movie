import {useCallback, useEffect, useState} from 'react';
import {
  ArrowRight,
  Check,
  Code2,
  Copy,
  ExternalLink,
  Play,
  Terminal,
} from 'lucide-react';

interface ApiDocsViewProps {
  onBack: () => void;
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

export function ApiDocsView({onBack}: ApiDocsViewProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const baseUrl = `${origin}/api/v1`;

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sampleSeriesId, setSampleSeriesId] = useState<string>('');
  const [sampleWatchId, setSampleWatchId] = useState<string>('');
  const [activeEndpointId, setActiveEndpointId] = useState<string>('home');
  const [testUrl, setTestUrl] = useState<string>('/api/v1/home');
  const [testLoading, setTestLoading] = useState(false);
  const [testResponse, setTestResponse] = useState<string>('');
  const [testStatus, setTestStatus] = useState<number | null>(null);
  const [codeLang, setCodeLang] = useState<CodeLang>('flutter');

  useEffect(() => {
    let active = true;
    fetch('/api/v1/home')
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
  }, []);

  const endpoints: EndpointDef[] = [
    {
      id: 'home',
      method: 'GET',
      path: '/home',
      title: 'الصفحة الرئيسية الكاملة',
      description: 'يعيد المختارات اليومية، أحدث الحلقات، الأفلام، جميع المسلسلات، والأرشيف.',
      samplePath: '/home',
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
      description: 'يعيد القصة، طاقم العمل، وجميع الحلقات مرتبة تصاعدياً من الحلقة الأولى.',
      samplePath: sampleSeriesId ? `/series/${sampleSeriesId}` : '/series?page=1',
    },
    {
      id: 'watch',
      method: 'GET',
      path: '/watch/{id}?includeStreams=1',
      title: 'بيانات المشاهدة والحلقة التالية',
      description: 'يعيد بيانات الحلقة/الفيلم، الحلقة السابقة والتالية، وروابط البث عند طلبها.',
      samplePath: sampleWatchId ? `/watch/${sampleWatchId}?includeStreams=1` : '/home',
    },
    {
      id: 'stream',
      method: 'GET',
      path: '/stream/{id}',
      title: 'روابط البث المباشر (HLS / MP4)',
      description: 'يعيد قائمة البث الجاهزة للتشغيل على ExoPlayer و AVPlayer مع playbackUrl.',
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

  const runLiveTest = useCallback(async (ep: EndpointDef) => {
    const path = `/api/v1${ep.samplePath}`;
    setActiveEndpointId(ep.id);
    setTestUrl(path);
    setTestLoading(true);
    setTestStatus(null);
    try {
      const res = await fetch(path);
      setTestStatus(res.status);
      const data = await res.json();
      setTestResponse(JSON.stringify(data, null, 2));
    } catch (err) {
      setTestResponse(err instanceof Error ? err.message : 'تعذر الاتصال بنقطة الـ API');
    } finally {
      setTestLoading(false);
    }
  }, []);

  useEffect(() => {
    runLiveTest(endpoints[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const snippets: Record<CodeLang, {label: string; code: string}> = {
    flutter: {
      label: 'Flutter / Dart',
      code: `import 'dart:convert';
import 'package:http/http.dart' as http;

class EilinApi {
  static const baseUrl = '${baseUrl}';

  static Future<Map<String, dynamic>> getHome() async {
    final res = await http.get(Uri.parse('\$baseUrl/home'));
    return jsonDecode(utf8.decode(res.bodyBytes))['data'];
  }

  static Future<String?> getStreamUrl(String itemId) async {
    final res = await http.get(Uri.parse('\$baseUrl/stream/\$itemId'));
    final data = jsonDecode(utf8.decode(res.bodyBytes))['data'];
    return data['primary']?['playbackUrl'];
  }
}`,
    },
    kotlin: {
      label: 'Android & TV (Kotlin)',
      code: `// Retrofit / OkHttp Base URL: "${baseUrl}/"
interface EilinApiService {
    @GET("home")
    suspend fun getHome(): ApiEnvelope<HomeData>

    @GET("catalog/{category}")
    suspend fun getCatalog(
        @Path("category") category: String,
        @Query("page") page: Int = 1
    ): ApiEnvelope<CatalogData>

    @GET("series/{id}")
    suspend fun getSeries(@Path("id") id: String): ApiEnvelope<SeriesDetail>

    @GET("stream/{id}")
    suspend fun getStream(@Path("id") id: String): ApiEnvelope<StreamBundle>
}`,
    },
    swift: {
      label: 'iOS / tvOS (Swift)',
      code: `struct EilinAPI {
    static let baseURL = URL(string: "${baseUrl}")!

    static func fetchHome() async throws -> Data {
        let url = baseURL.appendingPathComponent("home")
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
      code: `const EILIN_API = '${baseUrl}';

export async function fetchEilinHome() {
  const res = await fetch(\`\${EILIN_API}/home\`);
  const {data} = await res.json();
  return data;
}

export async function fetchPlaybackStream(id) {
  const res = await fetch(\`\${EILIN_API}/stream/\${id}\`);
  const {data} = await res.json();
  return data.primary?.playbackUrl ?? null;
}`,
    },
  };

  return (
    <div className="max-w-[1640px] mx-auto px-4 sm:px-6 lg:px-10 2xl:px-14 py-8 sm:py-10 space-y-8 animate-view-enter">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-6 border-b border-white/[0.08]">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="tv-focusable inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-zinc-200 text-xs sm:text-sm cursor-pointer mb-2"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للمنصة</span>
          </button>
          <div className="flex items-center gap-3">
            <span className="w-1.5 h-8 rounded-full bg-gradient-to-b from-amber-400 to-rose-500" />
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
              واجهة برمجة التطبيقات · Eilin API v1
            </h1>
          </div>
          <p className="text-sm sm:text-base text-zinc-300 max-w-2xl">
            اربط تطبيقك على الهواتف أو Android TV أو iOS مباشرة لجلب جميع المسلسلات والأفلام والحلقات وروابط البث المباشر بصيغة JSON موحدة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href="/api/v1/openapi.json"
            target="_blank"
            rel="noopener noreferrer"
            className="tv-focusable inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-zinc-100 text-xs sm:text-sm font-medium"
          >
            <ExternalLink className="w-4 h-4 text-amber-400" />
            <span>ملف OpenAPI 3.1 (JSON)</span>
          </a>
        </div>
      </div>

      {/* Base URL Bar */}
      <div className="rounded-2xl bg-[#10121B] border border-white/[0.08] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <span className="text-xs font-semibold text-amber-400">رابط الأساس (Base URL)</span>
          <p dir="ltr" className="font-mono text-sm sm:text-base text-white truncate select-all">
            {baseUrl}
          </p>
        </div>
        <button
          type="button"
          onClick={() => handleCopy('base-url', baseUrl)}
          className="tv-focusable shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-l from-amber-500 to-rose-500 text-white text-xs sm:text-sm font-bold shadow-lg cursor-pointer"
        >
          {copiedId === 'base-url' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          <span>{copiedId === 'base-url' ? 'تم النسخ' : 'نسخ رابط API'}</span>
        </button>
      </div>

      {/* Endpoints + Live Console Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-2.5">
          <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 mb-3">
            <Terminal className="w-4 h-4 text-amber-400" />
            <span>نقاط النهاية (Endpoints)</span>
          </h2>
          {endpoints.map((ep) => {
            const isActive = ep.id === activeEndpointId;
            return (
              <div
                key={ep.id}
                className={`rounded-2xl border p-3.5 sm:p-4 transition-all ${
                  isActive
                    ? 'bg-gradient-to-l from-amber-500/12 to-rose-500/10 border-amber-400/50'
                    : 'bg-[#10121B] border-white/[0.07] hover:border-white/20'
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
                    onClick={() => runLiveTest(ep)}
                    className="tv-focusable shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.08] hover:bg-amber-500 hover:text-black text-zinc-100 text-xs font-semibold transition-colors cursor-pointer"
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
                    testStatus && testStatus < 400 ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                <code className="font-mono text-xs text-zinc-200 truncate">{testUrl}</code>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {testStatus !== null && (
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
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
              {testLoading ? 'Loading live API response...' : testResponse}
            </pre>
          </div>

          {/* SDK Integration Snippets */}
          <div className="rounded-2xl bg-[#0B0D14] border border-white/[0.09] overflow-hidden">
            <div className="px-4 py-3 bg-[#121521] border-b border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Code2 className="w-4 h-4 text-amber-400" />
                <span>أمثلة الربط المباشر بتطبيقك</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(Object.keys(snippets) as CodeLang[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setCodeLang(lang)}
                    className={`tv-focusable px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      codeLang === lang
                        ? 'bg-amber-400 text-black font-bold'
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
                className="p-4 pt-12 text-xs font-mono text-amber-100/90 overflow-x-auto leading-relaxed"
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
