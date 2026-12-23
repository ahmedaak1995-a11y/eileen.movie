export type SdkTemplateId =
  | 'eilin-app-config.json'
  | 'eilin-client.ts'
  | 'eilin_api_client.dart'
  | 'EilinApiClient.kt'
  | 'EilinAPIClient.swift'
  | 'integration-guide.md';

export function renderSdkTemplate(
  fileId: SdkTemplateId,
  origin: string,
  requiresApiKey: boolean,
  apiVersionPath: '/api/v4' | '/api/v3' | '/api/v2' | '/api/v1' = '/api/v4',
): {filename: string; contentType: string; content: string} {
  const baseUrl = `${origin}${apiVersionPath}`;
  const authNote = requiresApiKey
    ? `Send permanent header: X-API-Key: <PERMANENT_KEY_FROM_EILEEN_ADMIN>`
    : `Send header: X-API-Key: <PERMANENT_KEY_FROM_EILEEN_ADMIN>`;

  if (fileId === 'eilin-app-config.json') {
    const manifest = {
      name: 'Eilin App Integration Config',
      apiVersion: '4.0.0',
      openApiVersion: '3.1.2',
      baseUrl,
      compatibleAliases: [`${origin}/api/v3`, `${origin}/api/v2`, `${origin}/api/v1`],
      legacyBaseUrl: `${origin}/api/v1`,
      authRequired: requiresApiKey,
      authHeader: requiresApiKey ? 'X-API-Key' : null,
      endpoints: {
        bootstrap: `${baseUrl}/bootstrap`,
        config: `${baseUrl}/config`,
        library: `${baseUrl}/library`,
        home: `${baseUrl}/home`,
        featured: `${baseUrl}/featured`,
        categories: `${baseUrl}/categories`,
        catalog: `${baseUrl}/catalog/{category}?page=1`,
        series: `${baseUrl}/series/{id}`,
        watch: `${baseUrl}/watch/{id}?includeStreams=1`,
        stream: `${baseUrl}/stream/{id}`,
        search: `${baseUrl}/search?q={query}`,
        sync: `${baseUrl}/sync`,
        liveUpdatesSse: `${baseUrl}/updates`,
        health: `${baseUrl}/health`,
      },
      player: {
        embedUrlTemplate: `${origin}/?embed=1&id={id}`,
        watermarkLogoUrl: `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
        supportsHls: true,
        supportsMp4: true,
        supportsAdFreeEmbed: true,
      },
      assets: {
        logoUrl: `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
        watermarkLogoUrl: `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
        icon512Url: `${origin}/assets/eilin-icon-512.png`,
        icon192Url: `${origin}/assets/eilin-icon-192.png`,
        faviconUrl: `${origin}/favicon.ico`,
        splashBackdropUrl: `${origin}/assets/splash-backdrop-4k.jpg`,
      },
      autoSync: {
        recommendedPollSeconds: 60,
        sseEndpoint: `${baseUrl}/updates`,
        etagEndpoint: `${baseUrl}/sync`,
      },
    };
    return {
      filename: 'eilin-app-config.json',
      contentType: 'application/json; charset=utf-8',
      content: JSON.stringify(manifest, null, 2),
    };
  }

  if (fileId === 'eilin-client.ts') {
    return {
      filename: 'eilin-client.ts',
      contentType: 'text/typescript; charset=utf-8',
      content: `/**
 * Eilin Platform Official App Client SDK v2.0 (TypeScript / React Native / Web)
 * Base URL: ${baseUrl}
 * Auth: ${authNote}
 * Includes: Full Catalog & Library, Native Player Streams + Embed Player URL, Logos, and Auto-Sync (SSE + ETag).
 */

export interface EilinBrandConfig {
  apiVersion: string;
  revision: number;
  siteName: string;
  tagline: string;
  banner: string;
  syncIntervalMinutes: number;
  heroRotateMs: number;
  player: {
    autoPlayNextEpisode: boolean;
    showWatermark: boolean;
    watermarkPosition: 'top-right' | 'top-left';
    watermarkLogoUrl: string;
    serverOrder: string[];
    embedUrlTemplate: string;
  };
  assets: {
    logoUrl: string;
    watermarkLogoUrl: string;
    icon512Url: string;
    icon192Url: string;
    faviconUrl: string;
    splashBackdropUrl: string;
  };
}

export interface EilinMediaItem {
  id: string;
  title: string;
  type: 'episode' | 'series' | 'movie';
  poster: string | null;
  widePoster: string | null;
  imageProxyUrl: string | null;
  episodeNumber: string | null;
  badge: string | null;
  pickReason: 'latest' | 'daily' | null;
  description: string | null;
  isCustom: boolean;
  embedPlayerUrl: string | null;
  endpoints: {
    detail: string;
    stream: string | null;
    embedPlayer: string | null;
  };
}

export interface EilinStreamSource {
  server: string;
  label: string;
  mode: 'hls' | 'mp4' | 'iframe' | 'unavailable';
  quality: string;
  isAdFree: boolean;
  isDirectPlayable: boolean;
  requiresWebView: boolean;
  playbackUrl: string | null;
  directUrl: string | null;
  proxyUrl: string | null;
  embedUrl: string | null;
  preferProxy: boolean;
  headers: Record<string, string> | null;
}

export interface EilinSeriesDetail {
  id: string;
  title: string;
  cover: string | null;
  coverProxyUrl: string | null;
  story: string;
  cast: string[];
  episodesCount: number;
  firstEpisode: EilinMediaItem | null;
  latestEpisode: EilinMediaItem | null;
  episodes: EilinMediaItem[];
}

export interface EilinStreamBundle {
  id: string;
  primary: EilinStreamSource | null;
  bestDirectStream: EilinStreamSource | null;
  embedFallback: EilinStreamSource | null;
  streams: EilinStreamSource[];
}

export interface EilinWatchDetail {
  id: string;
  title: string;
  type: 'episode' | 'movie';
  poster: string | null;
  posterProxyUrl: string | null;
  story: string;
  cast: string[];
  episodeNumber: string | null;
  prevEpisode: EilinMediaItem | null;
  nextEpisode: EilinMediaItem | null;
  episodes: EilinMediaItem[];
  embedPlayerUrl: string;
  playerBrand: {
    watermarkLogoUrl: string;
    showWatermark: boolean;
    watermarkPosition: 'top-right' | 'top-left';
    autoPlayNextEpisode: boolean;
  };
  stream?: {
    primary: EilinStreamSource | null;
    bestDirectStream: EilinStreamSource | null;
    embedFallback: EilinStreamSource | null;
    streams: EilinStreamSource[];
  };
}

export interface EilinHomeCatalog {
  dailyDate: string | null;
  featured: EilinMediaItem[];
  latestEpisodes: EilinMediaItem[];
  movies: EilinMediaItem[];
  allSeries: EilinMediaItem[];
  completedSeries: EilinMediaItem[];
}

export class EilinClient {
  private lastRevision = 0;

  constructor(
    private readonly baseUrl: string = '${baseUrl}',
    private readonly apiKey?: string,
    private readonly timeoutMs: number = 15000,
    private readonly maxRetries: number = 2,
  ) {}

  private async request<T>(path: string, extraHeaders?: Record<string, string>): Promise<T> {
    const cleanBase = this.baseUrl.replace(/\\/+$/, '');
    const headers: Record<string, string> = {Accept: 'application/json', ...(extraHeaders || {})};
    if (this.apiKey) headers['X-API-Key'] = this.apiKey;

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await fetch(\`\${cleanBase}\${path}\`, {
          headers,
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (res.status === 429 || res.status >= 500) {
          if (attempt < this.maxRetries) {
            await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
            continue;
          }
        }
        const json = (await res.json()) as {
          ok: boolean;
          data: T;
          error?: {code?: string; message?: string};
        };
        if (!res.ok || !json.ok) {
          throw new Error(json?.error?.message || \`Eilin API HTTP \${res.status}\`);
        }
        return json.data;
      } catch (err) {
        clearTimeout(timer);
        lastError = err;
        if (attempt < this.maxRetries) {
          await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
          continue;
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error('Eilin API connection failed');
  }

  getEmbedPlayerUrl(itemId: string): string {
    const origin = this.baseUrl.replace(/\\/api\\/v[12]\\/?$/, '');
    return \`\${origin}/?embed=1&id=\${encodeURIComponent(itemId)}\`;
  }

  ping() {
    return this.request<{service: string; version: string; revision: number; status: string}>('/health');
  }

  getConfig() {
    return this.request<EilinBrandConfig>('/config');
  }

  getBootstrap(refresh = false) {
    return this.request<{
      revision: number;
      config: EilinBrandConfig;
      home: EilinHomeCatalog;
    }>(\`/bootstrap\${refresh ? '?refresh=1' : ''}\`);
  }

  getFullLibrary(refresh = false) {
    return this.request<{
      revision: number;
      config: EilinBrandConfig;
      featured: EilinMediaItem[];
      latestEpisodes: EilinMediaItem[];
      movies: EilinMediaItem[];
      series: EilinMediaItem[];
      completedSeries: EilinMediaItem[];
    }>(\`/library\${refresh ? '?refresh=1' : ''}\`);
  }

  getHome(refresh = false) {
    return this.request<EilinHomeCatalog>(\`/home\${refresh ? '?refresh=1' : ''}\`);
  }

  getCatalog(category: 'latest' | 'series' | 'movies' | 'archive', page = 1) {
    return this.request<{category: string; title: string; items: EilinMediaItem[]}>(
      \`/catalog/\${category}?page=\${page}\`,
    );
  }

  getSeries(id: string) {
    return this.request<EilinSeriesDetail>(\`/series/\${encodeURIComponent(id)}\`);
  }

  getWatchWithStreams(id: string, refresh = false) {
    return this.request<EilinWatchDetail>(
      \`/watch/\${encodeURIComponent(id)}?includeStreams=1\${refresh ? '&refresh=1' : ''}\`,
    );
  }

  getStreams(id: string, refresh = false) {
    return this.request<EilinStreamBundle>(
      \`/stream/\${encodeURIComponent(id)}\${refresh ? '?refresh=1' : ''}\`,
    );
  }

  search(query: string) {
    return this.request<{query: string; items: EilinMediaItem[]}>(
      \`/search?q=\${encodeURIComponent(query)}\`,
    );
  }

  /** Automatically keeps your app synced whenever anything is added or changed on Eilin */
  startAutoSync(
    onDataUpdated: (snapshot: {revision: number; config: EilinBrandConfig; home: EilinHomeCatalog}) => void,
    pollMs = 60000,
  ): () => void {
    let stopped = false;

    const pullLatest = async () => {
      try {
        const snap = await this.getBootstrap(false);
        if (stopped) return;
        if (snap.revision !== this.lastRevision) {
          this.lastRevision = snap.revision;
          onDataUpdated(snap);
        }
      } catch {
        // Retry automatically on next cycle
      }
    };

    void pullLatest();
    const timer = setInterval(() => void pullLatest(), Math.max(15000, pollMs));

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined' && !this.apiKey) {
      const cleanBase = this.baseUrl.replace(/\\/+$/, '');
      es = new EventSource(\`\${cleanBase}/updates\`);
      es.addEventListener('update', () => {
        void pullLatest();
      });
    }

    return () => {
      stopped = true;
      clearInterval(timer);
      es?.close();
    };
  }
}
`,
    };
  }

  if (fileId === 'eilin_api_client.dart') {
    return {
      filename: 'eilin_api_client.dart',
      contentType: 'text/plain; charset=utf-8',
      content: `// Eilin Platform Official Flutter / Dart Client v2.0
// Base URL: ${baseUrl}
// Auth: ${authNote}
// Includes: Series, Movies, Episodes, Logos, Native Streams + Embed Player URL, and Auto-Sync.

import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;

class EilinMediaItem {
  final String id;
  final String title;
  final String type;
  final String? poster;
  final String? widePoster;
  final String? imageProxyUrl;
  final String? episodeNumber;
  final String? badge;
  final String? description;
  final String? embedPlayerUrl;

  EilinMediaItem({
    required this.id,
    required this.title,
    required this.type,
    this.poster,
    this.widePoster,
    this.imageProxyUrl,
    this.episodeNumber,
    this.badge,
    this.description,
    this.embedPlayerUrl,
  });

  String? get safeImageUrl => imageProxyUrl ?? poster ?? widePoster;

  factory EilinMediaItem.fromJson(Map<String, dynamic> json) => EilinMediaItem(
        id: json['id'] ?? '',
        title: json['title'] ?? '',
        type: json['type'] ?? 'episode',
        poster: json['poster'],
        widePoster: json['widePoster'],
        imageProxyUrl: json['imageProxyUrl'],
        episodeNumber: json['episodeNumber'],
        badge: json['badge'],
        description: json['description'],
        embedPlayerUrl: json['embedPlayerUrl'],
      );
}

class EilinStreamSource {
  final String server;
  final String label;
  final String mode;
  final String quality;
  final bool isAdFree;
  final bool isDirectPlayable;
  final bool requiresWebView;
  final String? playbackUrl;
  final String? directUrl;
  final String? proxyUrl;
  final String? embedUrl;
  final Map<String, String> headers;

  EilinStreamSource({
    required this.server,
    required this.label,
    required this.mode,
    required this.quality,
    required this.isAdFree,
    required this.isDirectPlayable,
    required this.requiresWebView,
    this.playbackUrl,
    this.directUrl,
    this.proxyUrl,
    this.embedUrl,
    this.headers = const {},
  });

  factory EilinStreamSource.fromJson(Map<String, dynamic> json) {
    final rawHeaders = (json['headers'] as Map?) ?? {};
    return EilinStreamSource(
      server: json['server'] ?? '',
      label: json['label'] ?? json['server'] ?? '',
      mode: json['mode'] ?? 'hls',
      quality: json['quality'] ?? 'HD',
      isAdFree: json['isAdFree'] ?? true,
      isDirectPlayable: json['isDirectPlayable'] ?? (json['mode'] == 'hls' || json['mode'] == 'mp4'),
      requiresWebView: json['requiresWebView'] ?? (json['mode'] == 'iframe'),
      playbackUrl: json['playbackUrl'],
      directUrl: json['directUrl'],
      proxyUrl: json['proxyUrl'],
      embedUrl: json['embedUrl'],
      headers: rawHeaders.map((k, v) => MapEntry(k.toString(), v.toString())),
    );
  }
}

class EilinApiClient {
  final String baseUrl;
  final String? apiKey;
  final Duration timeout;
  final int maxRetries;
  int _lastRevision = 0;

  EilinApiClient({
    this.baseUrl = '${baseUrl}',
    this.apiKey,
    this.timeout = const Duration(seconds: 15),
    this.maxRetries = 2,
  });

  Map<String, String> get _headers => {
        'Accept': 'application/json',
        if (apiKey != null && apiKey!.isNotEmpty) 'X-API-Key': apiKey!,
      };

  String buildEmbedPlayerUrl(String itemId) {
    final origin = baseUrl.replaceAll(RegExp(r'/api/v[12]/?\$'), '');
    return '\$origin/?embed=1&id=\${Uri.encodeComponent(itemId)}';
  }

  Future<Map<String, dynamic>> _getData(String path) async {
    final cleanBase = baseUrl.endsWith('/') ? baseUrl.substring(0, baseUrl.length - 1) : baseUrl;
    Object? lastError;

    for (var attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        final res = await http
            .get(Uri.parse('\$cleanBase\$path'), headers: _headers)
            .timeout(timeout);
        if ((res.statusCode == 429 || res.statusCode >= 500) && attempt < maxRetries) {
          await Future.delayed(Duration(milliseconds: 300 * (attempt + 1)));
          continue;
        }
        final decoded = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
        if (res.statusCode >= 400 || decoded['ok'] != true) {
          final errMsg = (decoded['error'] as Map?)?['message'] ?? 'Eilin API Error \${res.statusCode}';
          throw Exception(errMsg);
        }
        return decoded['data'] as Map<String, dynamic>;
      } catch (e) {
        lastError = e;
        if (attempt < maxRetries) {
          await Future.delayed(Duration(milliseconds: 300 * (attempt + 1)));
          continue;
        }
      }
    }
    throw Exception('Eilin API connection failed: \$lastError');
  }

  Future<Map<String, dynamic>> getConfig() => _getData('/config');
  Future<Map<String, dynamic>> getBootstrap({bool refresh = false}) =>
      _getData('/bootstrap\${refresh ? '?refresh=1' : ''}');
  Future<Map<String, dynamic>> getFullLibrary({bool refresh = false}) =>
      _getData('/library\${refresh ? '?refresh=1' : ''}');
  Future<Map<String, dynamic>> getHome({bool refresh = false}) =>
      _getData('/home\${refresh ? '?refresh=1' : ''}');
  Future<Map<String, dynamic>> getCatalog(String category, {int page = 1}) =>
      _getData('/catalog/\$category?page=\$page');
  Future<Map<String, dynamic>> getSeries(String id) =>
      _getData('/series/\${Uri.encodeComponent(id)}');
  Future<Map<String, dynamic>> getWatchWithStreams(String id, {bool refresh = false}) =>
      _getData('/watch/\${Uri.encodeComponent(id)}?includeStreams=1\${refresh ? '&refresh=1' : ''}');

  Future<List<EilinStreamSource>> getStreams(String id, {bool refresh = false}) async {
    final data = await _getData('/stream/\${Uri.encodeComponent(id)}\${refresh ? '?refresh=1' : ''}');
    final list = (data['streams'] as List? ?? []);
    return list.map((e) => EilinStreamSource.fromJson(e as Map<String, dynamic>)).toList();
  }

  Future<List<EilinMediaItem>> search(String query) async {
    final data = await _getData('/search?q=\${Uri.encodeQueryComponent(query)}');
    final list = (data['items'] as List? ?? []);
    return list.map((e) => EilinMediaItem.fromJson(e as Map<String, dynamic>)).toList();
  }

  /// Polls revision automatically so any new content, settings, or logos update live in the app.
  Timer startAutoSync(
    void Function(Map<String, dynamic> bootstrapData) onUpdated, {
    Duration interval = const Duration(seconds: 60),
  }) {
    Future<void> check() async {
      try {
        final health = await _getData('/health');
        final rev = (health['revision'] as num?)?.toInt() ?? 0;
        if (rev != _lastRevision) {
          final snap = await getBootstrap();
          _lastRevision = rev;
          onUpdated(snap);
        }
      } catch (_) {}
    }

    unawaited(check());
    return Timer.periodic(interval, (_) => check());
  }
}
`,
    };
  }

  if (fileId === 'EilinApiClient.kt') {
    return {
      filename: 'EilinApiClient.kt',
      contentType: 'text/plain; charset=utf-8',
      content: `// Eilin Platform Android & Android TV Client v2.0 (Kotlin + Retrofit + OkHttp)
// Base URL: ${baseUrl}/
// Auth: ${authNote}

package app.eilin.cinema.api

import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import retrofit2.http.GET
import retrofit2.http.Path
import retrofit2.http.Query

data class ApiEnvelope<T>(
    val ok: Boolean,
    val data: T
)

data class MediaItemDto(
    val id: String,
    val title: String,
    val type: String,
    val poster: String?,
    val widePoster: String?,
    val imageProxyUrl: String?,
    val episodeNumber: String?,
    val badge: String?,
    val sourceName: String?,
    val description: String?,
    val embedPlayerUrl: String?
)

data class CustomSectionDto(
    val id: String,
    val title: String,
    val subtitle: String?,
    val sourceName: String?,
    val items: List<MediaItemDto>
)

data class StreamSourceDto(
    val server: String,
    val label: String?,
    val mode: String,
    val quality: String,
    val isAdFree: Boolean?,
    val isDirectPlayable: Boolean?,
    val requiresWebView: Boolean?,
    val playbackUrl: String?,
    val directUrl: String?,
    val proxyUrl: String?,
    val embedUrl: String?,
    val headers: Map<String, String>?
)

data class HomeDataDto(
    val dailyDate: String?,
    val featured: List<MediaItemDto>,
    val latestEpisodes: List<MediaItemDto>,
    val movies: List<MediaItemDto>,
    val allSeries: List<MediaItemDto>,
    val completedSeries: List<MediaItemDto>,
    val customSections: List<CustomSectionDto> = emptyList()
)

data class BootstrapDto(
    val revision: Long,
    val config: Map<String, Any>,
    val home: HomeDataDto
)

data class LibraryDto(
    val revision: Long,
    val config: Map<String, Any>,
    val featured: List<MediaItemDto>,
    val latestEpisodes: List<MediaItemDto>,
    val movies: List<MediaItemDto>,
    val series: List<MediaItemDto>,
    val completedSeries: List<MediaItemDto>,
    val customSections: List<CustomSectionDto> = emptyList()
)

data class SilentSyncCatalogDto(
    val dailyDate: String?,
    val fetchedAt: Long?,
    val featured: List<MediaItemDto>,
    val latestEpisodes: List<MediaItemDto>,
    val movies: List<MediaItemDto>,
    val series: List<MediaItemDto>,
    val completedSeries: List<MediaItemDto>,
    val customSections: List<CustomSectionDto> = emptyList()
)

data class SilentSyncResponseDto(
    val ok: Boolean,
    val changed: Boolean,
    val revision: Long,
    val syncIntervalMinutes: Int?,
    val manifest: Map<String, Any>?,
    val catalog: SilentSyncCatalogDto?
)

data class SeriesDetailDto(
    val id: String,
    val title: String,
    val cover: String?,
    val coverProxyUrl: String?,
    val story: String,
    val cast: List<String>,
    val episodesCount: Int,
    val episodes: List<MediaItemDto>
)

data class StreamBundleDto(
    val primary: StreamSourceDto?,
    val bestDirectStream: StreamSourceDto?,
    val embedFallback: StreamSourceDto?,
    val streams: List<StreamSourceDto>
)

data class WatchDetailDto(
    val id: String,
    val title: String,
    val type: String,
    val poster: String?,
    val posterProxyUrl: String?,
    val story: String,
    val cast: List<String>,
    val episodeNumber: String?,
    val prevEpisode: MediaItemDto?,
    val nextEpisode: MediaItemDto?,
    val episodes: List<MediaItemDto>,
    val embedPlayerUrl: String?,
    val stream: StreamBundleDto?
)

interface EilinApiService {
    @GET("health")
    suspend fun ping(): ApiEnvelope<Map<String, Any>>

    @GET("config")
    suspend fun getConfig(): ApiEnvelope<Map<String, Any>>

    @GET("bootstrap")
    suspend fun getBootstrap(@Query("refresh") refresh: String = "0"): ApiEnvelope<BootstrapDto>

    @GET("library")
    suspend fun getFullLibrary(@Query("refresh") refresh: String = "0"): ApiEnvelope<LibraryDto>

    @GET("home")
    suspend fun getHome(@Query("refresh") refresh: String = "0"): ApiEnvelope<HomeDataDto>

    @GET("sync")
    suspend fun sync(): ApiEnvelope<Map<String, Any>>

    @GET("catalog/{category}")
    suspend fun getCatalog(
        @Path("category") category: String,
        @Query("page") page: Int = 1
    ): ApiEnvelope<Map<String, Any>>

    @GET("series/{id}")
    suspend fun getSeries(@Path("id") id: String): ApiEnvelope<SeriesDetailDto>

    @GET("watch/{id}")
    suspend fun getWatch(
        @Path("id") id: String,
        @Query("includeStreams") includeStreams: String = "1",
        @Query("refresh") refresh: String = "0"
    ): ApiEnvelope<WatchDetailDto>

    @GET("stream/{id}")
    suspend fun getStream(
        @Path("id") id: String,
        @Query("refresh") refresh: String = "0"
    ): ApiEnvelope<StreamBundleDto>

    @GET("search")
    suspend fun search(@Query("q") query: String): ApiEnvelope<Map<String, Any>>
}

/** Direct client for the internal Silent Android Bridge (${origin}/api/android/) */
interface EilinAndroidBridgeService {
    @GET("status")
    suspend fun getStatus(): Map<String, Any>

    @GET("manifest")
    suspend fun getManifest(): ApiEnvelope<Map<String, Any>>

    @GET("silent-sync")
    suspend fun silentSync(
        @Query("since") sinceRevision: Long = 0L,
        @Query("refresh") refresh: String = "0"
    ): SilentSyncResponseDto

    @GET("series/{id}")
    suspend fun getSeries(@Path("id") id: String): ApiEnvelope<SeriesDetailDto>

    @GET("stream-bundle/{id}")
    suspend fun getStreamBundle(
        @Path("id") id: String,
        @Query("refresh") refresh: String = "0"
    ): ApiEnvelope<WatchDetailDto>
}

object EilinOkHttpFactory {
    /**
     * Pass the single PERMANENT X-API-Key copied once from the hidden /eileen admin dashboard.
     * It is automatically sent to /api/v3/*, /api/v2/*, and /api/android/* endpoints.
     */
    fun buildClient(permanentApiKey: String): OkHttpClient =
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .addInterceptor { chain ->
                val reqBuilder = chain.request().newBuilder()
                    .header("Accept", "application/json")
                    .header("X-API-Key", permanentApiKey.trim())
                chain.proceed(reqBuilder.build())
            }
            .build()
}
`,
    };
  }

  if (fileId === 'EilinAPIClient.swift') {
    return {
      filename: 'EilinAPIClient.swift',
      contentType: 'text/plain; charset=utf-8',
      content: `// Eilin Platform iOS / tvOS Swift Client v2.0
// Base URL: ${baseUrl}
// Auth: ${authNote}

import Foundation

public struct EilinEnvelope<T: Decodable>: Decodable {
    public let ok: Bool
    public let data: T
}

public struct EilinMediaItem: Decodable, Identifiable {
    public let id: String
    public let title: String
    public let type: String
    public let poster: String?
    public let widePoster: String?
    public let imageProxyUrl: String?
    public let episodeNumber: String?
    public let badge: String?
    public let description: String?
    public let embedPlayerUrl: String?
}

public struct EilinStreamSource: Decodable {
    public let server: String
    public let label: String?
    public let mode: String
    public let quality: String
    public let isAdFree: Bool?
    public let isDirectPlayable: Bool?
    public let requiresWebView: Bool?
    public let playbackUrl: String?
    public let directUrl: String?
    public let proxyUrl: String?
    public let embedUrl: String?
    public let headers: [String: String]?
}

public struct EilinStreamBundle: Decodable {
    public let primary: EilinStreamSource?
    public let bestDirectStream: EilinStreamSource?
    public let embedFallback: EilinStreamSource?
    public let streams: [EilinStreamSource]
}

public final class EilinAPIClient {
    private let baseURL: URL
    private let apiKey: String?
    private let session: URLSession

    public init(baseURL: URL = URL(string: "${baseUrl}")!, apiKey: String? = nil) {
        self.baseURL = baseURL
        self.apiKey = apiKey
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 15
        config.timeoutIntervalForResource = 30
        config.waitsForConnectivity = true
        self.session = URLSession(configuration: config)
    }

    public func fetchStreams(itemId: String, refresh: Bool = false) async throws -> EilinStreamBundle {
        var components = URLComponents(
            url: baseURL.appendingPathComponent("stream/\\(itemId)"),
            resolvingAgainstBaseURL: false
        )!
        if refresh {
            components.queryItems = [URLQueryItem(name: "refresh", value: "1")]
        }
        var req = URLRequest(url: components.url!)
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let apiKey, !apiKey.isEmpty {
            req.setValue(apiKey, forHTTPHeaderField: "X-API-Key")
        }
        let (data, _) = try await session.data(for: req)
        let decoded = try JSONDecoder().decode(EilinEnvelope<EilinStreamBundle>.self, from: data)
        return decoded.data
    }

    public func checkRevision() async throws -> Int64 {
        let req = URLRequest(url: baseURL.appendingPathComponent("health"))
        let (data, _) = try await session.data(for: req)
        let obj = try JSONSerialization.jsonObject(with: data) as? [String: Any]
        let inner = obj?["data"] as? [String: Any]
        return (inner?["revision"] as? NSNumber)?.int64Value ?? 0
    }
}
`,
    };
  }

  return {
    filename: 'integration-guide.md',
    contentType: 'text/markdown; charset=utf-8',
    content: `# دليل ربط التطبيق الخارجي مع منصة ايلين (Eilin API v4.0.0 · OpenAPI 3.1.2)

- **Base URL (Latest v4)**: \`${origin}/api/v4\`
- **Compatible Aliases**: \`${origin}/api/v3\` · \`${origin}/api/v2\` · \`${origin}/api/v1\`
- **OpenAPI 3.1.2 Spec**: \`${origin}/api/v4/openapi.json\`
- **Live SSE Auto-Updates**: \`${origin}/api/v4/updates\`
- **Authentication**: ${authNote}

## 1. الإقلاع السريع + الشعارات وإعدادات المشغل (\`/bootstrap\` و \`/config\`)
- \`GET ${origin}/api/v4/bootstrap\` — يجلب \`revision\` + إعدادات المنصة والهوية البصرية الكاملة (\`config.intro\` بكل التحكم، \`config.siteControls\` لكل مفاصل المنصة، \`config.assets\`، و\`config.player\`) + جميع أقسام الصفحة الرئيسية في طلب واحد.
- \`GET ${origin}/api/v4/library\` — يجلب مكتبة أوسع (أحدث الحلقات + المسلسلات + الأفلام + الأعمال الكاملة + الأعمال المخصصة من لوحة التحكم).

## 2. التحديث التلقائي الفوري لأي محتوى أو شعار يُضاف للمنصة
- **بث فوري (Server-Sent Events)**: اتصل بـ \`GET ${origin}/api/v4/updates\` لتستقبل حدث \`update\` لحظياً فور إضافة أي مسلسل أو حلقة أو فيلم أو تعديل الشعارات أو الانترو من لوحة التحكم.
- **مزامنة ذكية (ETag + Revision)**: \`GET ${origin}/api/v4/sync\` أو \`GET ${origin}/api/v4/health\` للتحقق من رقم \`revision\`.

## 3. المشغل، الشعار المائي، وجميع سيرفرات البث الخالية من الإعلانات
- **للمشغلات الأصلية (Media3 / ExoPlayer / AVPlayer / media_kit)**: استخدم \`GET ${origin}/api/v4/watch/{id}?includeStreams=1\` أو \`GET ${origin}/api/v4/stream/{id}\`؛ وستحصل على \`bestDirectStream\` وجميع السيرفرات مع \`headers\` و \`playerBrand.watermarkLogoUrl\`.
- **لتضمين مشغل ايلين الجاهز بشعاره وسيرفراته مباشرة داخل WebView**: افتح \`${origin}/?embed=1&id={id}\` (موجود داخل حقل \`embedPlayerUrl\` في كل حلقة وفيلم).

## 4. سيرفر المزامنة الصامت المدمج للأندرويد و Android TV ومفتاح X-API-Key الدائم (\`/api/android/*\`)
- **مفتاح واحد دائم غير قابل للتغيير**: انسخ \`X-API-Key\` مرة واحدة من تبويب **سيرفر الأندرويد الصامت** داخل \`/eileen\` واستخدمه في كافة طلبات \`/api/v4/*\` و \`/api/v3/*\` و \`/api/v2/*\` و \`/api/android/*\`.
- \`GET ${origin}/api/android/silent-sync?since={revision}\` — يرجع \`changed: false\` عند عدم وجود تحديثات، أو يرسل الكتالوج الكامل (مع \`customSections\` الخالية من التكرار والشعارات) فور تغير المحتوى.
- \`GET ${origin}/api/android/live\` — بث SSE لحظي لإيقاظ التطبيق وتحديث المحتوى بصمت (أضف \`?includeData=1\` لاستلام البيانات مباشرة داخل الحدث).
- \`GET ${origin}/api/android/stream-bundle/{id}\` — يجلب تفاصيل الحلقة + كافة سيرفرات البث وترويسات التشغيل في طلب واحد.
- ملفات الأندرويد الجاهزة:
  - \`EilinMedia3PlayerActivity.kt\` (مشغل **Jetpack Media3 1.11.2** الأصلي مع ExoPlayer + MediaSession + ريموت Android TV كامل): \`${origin}/api/android/sdk/EilinMedia3PlayerActivity.kt\`
  - \`EilinTvMainActivity.kt\` (واجهة Android TV / TV Box مع جسر \`window.EilinMedia3Bridge\`): \`${origin}/api/android/sdk/EilinTvMainActivity.kt\`
  - \`build-media3-deps.gradle.kts\` (اعتمادات Gradle لـ Media3 1.11.2): \`${origin}/api/android/sdk/build-media3-deps.gradle.kts\`
  - \`AndroidManifest-TV-snippet.xml\` (تهيئة Leanback TV و TV Box): \`${origin}/api/android/sdk/AndroidManifest-TV-snippet.xml\`
  - \`EilinSilentSyncWorker.kt\` (مزامنة بالخلفية + مستمع لحظي \`startRealtimeListener\`): \`${origin}/api/android/sdk/EilinSilentSyncWorker.kt\`
  - \`eilin-android-config.json\`: \`${origin}/api/android/sdk/eilin-android-config.json\`

## 5. ملفات الربط الجاهزة للتحميل (v3.0.0)
- ملف الإعدادات والروابط الشامل JSON: \`${baseUrl}/sdk/eilin-app-config.json\`
- TypeScript / React Native: \`${baseUrl}/sdk/eilin-client.ts\`
- Flutter / Dart: \`${baseUrl}/sdk/eilin_api_client.dart\`
- Android / Android TV (Kotlin): \`${baseUrl}/sdk/EilinApiClient.kt\`
- Android Jetpack Media3 1.11.2 Player: \`${origin}/api/android/sdk/EilinMedia3PlayerActivity.kt\`
- Android TV Host + JS Bridge: \`${origin}/api/android/sdk/EilinTvMainActivity.kt\`
- Android WorkManager Silent Sync Worker: \`${origin}/api/android/sdk/EilinSilentSyncWorker.kt\`
- iOS / tvOS (Swift): \`${baseUrl}/sdk/EilinAPIClient.swift\`
`,
  };
}
