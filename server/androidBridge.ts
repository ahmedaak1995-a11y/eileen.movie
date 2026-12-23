import crypto from 'crypto';
import express, {type Request, type Response, type Router} from 'express';
import type {
  AndroidBridgeSettings,
  HomeCatalog,
  MediaItem,
  ResolvedStream,
  SeriesDetail,
  SiteSettings,
  WatchDetail,
} from '../src/types.ts';
import type {PlatformUpdateEvent} from './adminStore.ts';
import type {CatalogCategory} from './apiV1.ts';

export interface AndroidBridgeDeps {
  isAllowedUrl: (rawUrl: string) => boolean;
  loadHomeCatalog: (bypassCache?: boolean) => Promise<HomeCatalog>;
  loadCatalogPage: (category: CatalogCategory, page: number) => Promise<MediaItem[]>;
  searchCatalog: (query: string) => Promise<MediaItem[]>;
  loadSeriesDetail: (url: string) => Promise<SeriesDetail>;
  loadWatchDetail: (url: string, bypassCache?: boolean) => Promise<WatchDetail>;
  resolveUnifiedStreams: (url: string, bypassCache?: boolean) => Promise<ResolvedStream[]>;
  getSiteSettings: () => SiteSettings;
  getAndroidBridgeSettings: () => AndroidBridgeSettings;
  verifyAndroidBridgeToken: (token: string) => boolean;
  verifyPermanentApiKey: (token: string) => boolean;
  onLiveClientChange?: (delta: 1 | -1) => void;
  getPlatformRevision: () => number;
  subscribePlatformUpdates: (listener: (ev: PlatformUpdateEvent) => void) => () => void;
  findActorWorks?: (
    name: string,
    actorUrl?: string,
  ) => Promise<{
    name: string;
    total: number;
    seriesCount: number;
    moviesCount: number;
    works: MediaItem[];
  }>;
}

const VALID_CATEGORIES = new Set<CatalogCategory>(['latest', 'series', 'movies', 'archive']);

function sanitizeOrigin(req: Request): string {
  const configuredAppUrl = (process.env.APP_URL || '').trim();
  if (configuredAppUrl && configuredAppUrl !== 'MY_APP_URL') {
    try {
      const u = new URL(configuredAppUrl);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        return `${u.protocol}//${u.host}`;
      }
    } catch {
      // Fallback
    }
  }
  const rawHost = String(req.get('x-forwarded-host') || req.get('host') || 'localhost:3000')
    .split(',')[0]
    .trim();
  const safeHost = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : 'localhost:3000';
  const rawProto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isLocal = safeHost.startsWith('localhost') || safeHost.startsWith('127.0.0.1');
  const safeProto = rawProto === 'https' || (!isLocal && rawProto !== 'http') ? 'https' : 'http';
  return `${safeProto}://${safeHost}`;
}

function makeAbs(origin: string, maybeRel?: string): string | null {
  if (!maybeRel) return null;
  if (maybeRel.startsWith('http://') || maybeRel.startsWith('https://')) return maybeRel;
  if (maybeRel.startsWith('/')) return `${origin}${maybeRel}`;
  return `${origin}/${maybeRel}`;
}

function proxyImg(origin: string, abs: string | null): string | null {
  if (!abs) return null;
  if ((abs.startsWith('http://') || abs.startsWith('https://')) && !abs.startsWith(origin)) {
    return `${origin}/api/image-proxy?url=${encodeURIComponent(abs)}`;
  }
  return abs;
}

function formatAndroidItem(item: MediaItem, origin: string) {
  const absPoster = makeAbs(origin, item.poster);
  const absWide = makeAbs(origin, item.widePoster) || absPoster;
  return {
    id: item.id,
    title: item.title,
    type: item.type,
    poster: absPoster,
    widePoster: absWide,
    imageProxyUrl: proxyImg(origin, absPoster),
    episodeNumber: item.episodeNumber || null,
    badge: item.badge || null,
    sourceName: item.sourceName || 'ايلين',
    description: item.description || null,
    detailEndpoint:
      item.type === 'series'
        ? `${origin}/api/android/series/${item.id}`
        : `${origin}/api/android/stream-bundle/${item.id}`,
    streamEndpoint:
      item.type === 'series' ? null : `${origin}/api/android/stream-bundle/${item.id}`,
    embedPlayerUrl:
      item.type === 'series' ? null : `${origin}/?embed=1&id=${encodeURIComponent(item.id)}`,
  };
}

function formatAndroidStream(stream: ResolvedStream, origin: string) {
  const absUrl = makeAbs(origin, stream.url);
  const absProxy = makeAbs(origin, stream.proxyUrl);
  const absEmbed = makeAbs(origin, stream.embedUrl);
  const isDirect = stream.mode === 'hls' || stream.mode === 'mp4';
  const playbackUrl =
    stream.mode === 'hls'
      ? (stream.preferProxy && absProxy ? absProxy : absUrl) || absProxy || absEmbed
      : absUrl || absProxy || absEmbed;

  return {
    server: stream.name,
    label: stream.label || stream.name,
    mode: stream.mode,
    quality: stream.quality || (stream.mode === 'hls' ? 'Multi-HD HLS' : 'HD'),
    isAdFree: stream.isAdFree ?? true,
    isDirectPlayable: isDirect,
    requiresWebView: stream.mode === 'iframe',
    playbackUrl,
    directUrl: stream.mode === 'hls' || stream.mode === 'iframe' ? absUrl : null,
    proxyUrl: absProxy || (stream.mode === 'mp4' ? absUrl : null),
    embedUrl: absEmbed || null,
    headers: isDirect
      ? {
          'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          Referer: `${origin}/`,
        }
      : null,
  };
}

function safeEqualKey(provided: string, expected: string): boolean {
  const a = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const b = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(a, b);
}

export function createAndroidBridgeRouter(deps: AndroidBridgeDeps): Router {
  const router = express.Router();

  router.use((req, res, next) => {
    const bridge = deps.getAndroidBridgeSettings();
    const reqOrigin = req.get('origin');
    const hostOrigin = sanitizeOrigin(req);

    res.setHeader('X-Eilin-Android-Bridge', '4.0');
    res.setHeader('X-Eilin-Auth-Mode', 'permanent-x-api-key');

    // Only reflect same-origin when key-based auth is active (never wildcard on authenticated routes)
    if (reqOrigin && reqOrigin === hostOrigin) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Accept, X-API-Key, X-Android-Key, Authorization, If-None-Match',
    );

    if (req.method === 'OPTIONS') return res.status(204).end();
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return res.status(405).json({ok: false, error: 'GET only'});
    }
    if (!bridge.enabled) {
      return res.status(503).json({
        ok: false,
        error: 'تم إيقاف خادم المزامنة الصامت لتطبيق الأندرويد مؤقتاً من لوحة التحكم',
      });
    }
    next();
  });

  // Public bridge ping / status (safe metadata only)
  router.get('/status', (req, res) => {
    const origin = sanitizeOrigin(req);
    const bridge = deps.getAndroidBridgeSettings();
      res.json({
        ok: true,
        enabled: bridge.enabled,
        packageName: bridge.packageName,
        revision: deps.getPlatformRevision(),
        silentSyncIntervalMinutes: bridge.silentSyncIntervalMinutes,
        requireToken: true,
        authHeader: 'X-API-Key',
        permanentKeyActive: true,
        media3: {
          version: '1.11.2',
          engine: 'androidx.media3.exoplayer',
          jsBridgeName: 'EilinMedia3Bridge',
          hls: true,
          dash: true,
          mp4: true,
          mediaSession: true,
          leanbackTv: true,
          fullDpadRemote: true,
        },
        endpoints: {
          manifest: `${origin}/api/android/manifest`,
          silentSync: `${origin}/api/android/silent-sync`,
          liveSse: `${origin}/api/android/live`,
          streamBundle: `${origin}/api/android/stream-bundle/{id}`,
          series: `${origin}/api/android/series/{id}`,
          sdkMedia3Player: `${origin}/api/android/sdk/EilinMedia3PlayerActivity.kt`,
          sdkTvHost: `${origin}/api/android/sdk/EilinTvMainActivity.kt`,
          sdkGradleDeps: `${origin}/api/android/sdk/build-media3-deps.gradle.kts`,
          sdkManifestTv: `${origin}/api/android/sdk/AndroidManifest-TV-snippet.xml`,
        },
      });
    });

    // Downloadable Android project files (also accessible inside /eileen)
    router.get('/sdk/:file', (req, res) => {
      const origin = sanitizeOrigin(req);
      const file = String(req.params.file || '').trim();
      const bridge = deps.getAndroidBridgeSettings();
      const settings = deps.getSiteSettings();

      if (file === 'eilin-android-config.json') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        if (req.query.download === '1') {
          res.setHeader('Content-Disposition', 'attachment; filename="eilin-android-config.json"');
        }
        return res.send(
          JSON.stringify(
            {
              packageName: bridge.packageName,
              siteName: settings.siteName,
              apiVersion: '4.0.0',
              baseUrl: `${origin}/api/android/`,
              apiV4BaseUrl: `${origin}/api/v4/`,
              apiV3BaseUrl: `${origin}/api/v3/`,
              apiV2BaseUrl: `${origin}/api/v2/`,
              silentSyncUrl: `${origin}/api/android/silent-sync`,
              liveSseUrl: `${origin}/api/android/live`,
              manifestUrl: `${origin}/api/android/manifest`,
              embedPlayerTemplate: `${origin}/?embed=1&id={id}`,
              silentSyncIntervalMinutes: bridge.silentSyncIntervalMinutes,
              authRequired: true,
              authHeader: 'X-API-Key',
              permanentKeyNote: 'Paste your permanent X-API-Key from /eileen admin dashboard once.',
              media3: {
                version: '1.11.2',
                docsUrl: 'https://developer.android.com/media/media3',
                jsBridgeName: 'EilinMedia3Bridge',
                supportsAndroidTv: true,
                supportsTvBoxRemote: true,
                supportsHls: true,
                supportsDash: true,
                supportsMp4: true,
                supportsMediaSession: true,
                supportsAdaptiveBitrate: true,
                seekStepSeconds: 10,
                recommendedLoadControl: {
                  minBufferMs: 15000,
                  maxBufferMs: 50000,
                  bufferForPlaybackMs: 2500,
                  bufferForPlaybackAfterRebufferMs: 5000,
                },
                sdkFiles: {
                  media3PlayerActivity: `${origin}/api/android/sdk/EilinMedia3PlayerActivity.kt?download=1`,
                  tvMainActivity: `${origin}/api/android/sdk/EilinTvMainActivity.kt?download=1`,
                  gradleDeps: `${origin}/api/android/sdk/build-media3-deps.gradle.kts?download=1`,
                  manifestSnippet: `${origin}/api/android/sdk/AndroidManifest-TV-snippet.xml?download=1`,
                  silentSyncWorker: `${origin}/api/android/sdk/EilinSilentSyncWorker.kt?download=1`,
                },
              },
              assets: {
                logoUrl: `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
                icon512Url: `${origin}/assets/eilin-icon-512.png`,
                splashBackdropUrl: `${origin}/assets/splash-backdrop-4k.jpg`,
              },
            },
            null,
            2,
          ),
        );
      }

    if (file === 'EilinSilentSyncWorker.kt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="EilinSilentSyncWorker.kt"');
      }
      return res.send(`// Eilin Internal Silent Sync Worker & Live Bridge for Android / Android TV
// Package: ${bridge.packageName}
// Base URL: ${origin}/api/android/

package ${bridge.packageName}.sync

import android.content.Context
import android.util.Log
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject

class EilinSilentSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences("eilin_silent_cache", Context.MODE_PRIVATE)
        val lastRev = prefs.getLong("revision", 0L)
        val androidKey = prefs.getString("android_bridge_key", null)

        val client = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()

        val url = "${origin}/api/android/silent-sync?since=\$lastRev"
        val reqBuilder = Request.Builder().url(url).header("Accept", "application/json")
        if (!androidKey.isNullOrBlank()) {
            reqBuilder.header("X-API-Key", androidKey)
        }

        return try {
            client.newCall(reqBuilder.build()).execute().use { res ->
                if (!res.isSuccessful) return Result.retry()
                val bodyStr = res.body?.string() ?: return Result.success()
                val json = JSONObject(bodyStr)
                if (json.optBoolean("ok") && json.optBoolean("changed")) {
                    val newRev = json.optLong("revision", lastRev)
                    prefs.edit()
                        .putLong("revision", newRev)
                        .putString("catalog_snapshot_json", bodyStr)
                        .putLong("synced_at", System.currentTimeMillis())
                        .apply()
                }
            }
            Result.success()
        } catch (e: Exception) {
            Log.w("EilinSilentSync", "Silent retry scheduled", e)
            Result.retry()
        }
    }

    companion object {
        private const val WORK_NAME = "eilin_silent_background_sync"

        fun schedule(context: Context, intervalMinutes: Long = ${Math.max(15, bridge.silentSyncIntervalMinutes)}) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val req = PeriodicWorkRequestBuilder<EilinSilentSyncWorker>(
                intervalMinutes.coerceAtLeast(15L),
                TimeUnit.MINUTES
            ).setConstraints(constraints).build()

            WorkManager.getInstance(context).enqueueUniquePeriodicWork(
                WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                req
            )
        }

        /**
         * Opens a persistent real-time SSE stream to receive instant push updates
         * whenever new episodes, movies, sources, or settings change on Eilin.
         */
        fun startRealtimeListener(
            permanentApiKey: String,
            onSyncEvent: (revision: Long, reason: String) -> Unit
        ): okhttp3.Call {
            val sseClient = OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(0, TimeUnit.MILLISECONDS)
                .retryOnConnectionFailure(true)
                .build()

            val request = Request.Builder()
                .url("${origin}/api/android/live")
                .header("Accept", "text/event-stream")
                .header("X-API-Key", permanentApiKey)
                .build()

            val call = sseClient.newCall(request)
            Thread {
                try {
                    call.execute().use { response ->
                        val source = response.body?.source() ?: return@use
                        var currentEvent = ""
                        while (!source.exhausted()) {
                            val line = source.readUtf8Line() ?: break
                            if (line.startsWith("event:")) {
                                currentEvent = line.removePrefix("event:").trim()
                            } else if (line.startsWith("data:") && (currentEvent == "sync" || currentEvent == "ready")) {
                                val data = line.removePrefix("data:").trim()
                                try {
                                    val obj = JSONObject(data)
                                    val rev = obj.optLong("revision", 0L)
                                    val reason = obj.optString("reason", currentEvent)
                                    onSyncEvent(rev, reason)
                                } catch (_: Exception) {}
                            }
                        }
                    }
                } catch (_: Exception) {
                    // Caller can reconnect on backoff
                }
            }.start()
            return call
        }
    }
}
`);
    }

    if (file === 'EilinMedia3PlayerActivity.kt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="EilinMedia3PlayerActivity.kt"');
      }
      return res.send(`// Eilin Native Android TV / TV Box Player powered by Jetpack Media3 1.11.2
// Docs: https://developer.android.com/media/media3
// Package: ${bridge.packageName}.player
// Features: ExoPlayer + HLS/DASH/MP4 + OkHttpDataSource + MediaSession + Full D-Pad/Remote Control + Watermark + Silent Failover

package ${bridge.packageName}.player

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.session.MediaSession
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import java.util.concurrent.TimeUnit
import okhttp3.OkHttpClient
import org.json.JSONArray
import org.json.JSONObject

@OptIn(UnstableApi::class)
class EilinMedia3PlayerActivity : AppCompatActivity() {

    private var player: ExoPlayer? = null
    private var mediaSession: MediaSession? = null
    private lateinit var playerView: PlayerView
    private lateinit var hudBadge: TextView
    private val mainHandler = Handler(Looper.getMainLooper())
    private val streamsList = mutableListOf<JSONObject>()
    private var currentStreamIdx = 0
    private var itemId: String = ""
    private var mediaTitle: String = "ايلين"
    private var posterUrl: String = ""
    private var resumeSeconds: Long = 0L
    private var autoPlayNext: Boolean = true
    private var hasNextEpisode: Boolean = false
    private var seekAccumSeconds: Long = 0L
    private var seekAccumDir: Int = 0
    private var lastSeekTs: Long = 0L

    private val progressRunnable = object : Runnable {
        override fun run() {
            player?.let { p ->
                if (p.isPlaying || p.playbackState == Player.STATE_READY) {
                    val curSec = (p.currentPosition / 1000L).coerceAtLeast(0L)
                    val durSec = (p.duration / 1000L).coerceAtLeast(0L)
                    EilinTvMainActivity.emitMedia3Progress(itemId, curSec, durSec, false)
                }
            }
            mainHandler.postDelayed(this, 5000L)
        }
    }

    private val hideHudRunnable = Runnable {
        hudBadge.visibility = View.GONE
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        hideSystemBars()

        val rawPayload = intent.getStringExtra(EXTRA_PAYLOAD_JSON) ?: "{}"
        val payload = try { JSONObject(rawPayload) } catch (_: Exception) { JSONObject() }
        itemId = payload.optString("id", "")
        mediaTitle = payload.optString("title", "ايلين")
        posterUrl = payload.optString("poster", "")
        resumeSeconds = payload.optLong("resumeSeconds", 0L)
        autoPlayNext = payload.optBoolean("autoPlayNext", true)
        hasNextEpisode = payload.optBoolean("hasNextEpisode", false)

        val arr = payload.optJSONArray("streams") ?: JSONArray()
        for (i in 0 until arr.length()) {
            val obj = arr.optJSONObject(i) ?: continue
            val mode = obj.optString("mode", "")
            val url = obj.optString("url", "")
            if ((mode == "hls" || mode == "mp4") && url.startsWith("http")) {
                streamsList.add(obj)
            }
        }

        val root = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
        }

        playerView = PlayerView(this).apply {
            useController = true
            controllerShowTimeoutMs = 4500
            controllerHideOnTouch = true
            resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
            setShowNextButton(hasNextEpisode)
            setShowFastForwardButton(true)
            setShowRewindButton(true)
            setShowSubtitleButton(true)
            setShowBuffering(PlayerView.SHOW_BUFFERING_WHEN_PLAYING)
            isFocusable = true
            isFocusableInTouchMode = true
        }
        root.addView(
            playerView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )

        hudBadge = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 20f
            setBackgroundColor(Color.parseColor("#CC0A0406"))
            setPadding(36, 18, 36, 18)
            visibility = View.GONE
            gravity = Gravity.CENTER
        }
        root.addView(
            hudBadge,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER
            )
        )

        setContentView(root)

        if (streamsList.isEmpty()) {
            Toast.makeText(this, "لا يوجد بث مباشر متاح حالياً", Toast.LENGTH_SHORT).show()
            finish()
            return
        }

        initMedia3Player()
        loadStreamAtIndex(0)
        mainHandler.postDelayed(progressRunnable, 4000L)
    }

    private fun initMedia3Player() {
        val okHttp = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .build()

        val dataSourceFactory = OkHttpDataSource.Factory(okHttp)
            .setUserAgent("Mozilla/5.0 (Linux; Android 14; TV) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36")

        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 50_000, 2_500, 5_000)
            .build()

        val trackSelector = DefaultTrackSelector(this).apply {
            setParameters(buildUponParameters().setForceHighestSupportedBitrate(false))
        }

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build()

        val exo = ExoPlayer.Builder(this)
            .setTrackSelector(trackSelector)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSourceFactory))
            .setSeekBackIncrementMs(SEEK_STEP_MS)
            .setSeekForwardIncrementMs(SEEK_STEP_MS)
            .build()
            .apply {
                setAudioAttributes(audioAttributes, true)
                playWhenReady = true
                addListener(object : Player.Listener {
                    override fun onPlayerError(error: PlaybackException) {
                        // Silent failover to next resolved stream automatically
                        if (currentStreamIdx + 1 < streamsList.size) {
                            resumeSeconds = (currentPosition / 1000L).coerceAtLeast(resumeSeconds)
                            currentStreamIdx += 1
                            loadStreamAtIndex(currentStreamIdx)
                        } else {
                            showHud("تعذر تشغيل البث — اضغط رجوع لإعادة المحاولة")
                        }
                    }

                    override fun onPlaybackStateChanged(playbackState: Int) {
                        if (playbackState == Player.STATE_ENDED) {
                            val dur = (duration / 1000L).coerceAtLeast(0L)
                            EilinTvMainActivity.emitMedia3Progress(itemId, dur, dur, true)
                            if (autoPlayNext && hasNextEpisode) {
                                EilinTvMainActivity.emitMedia3Next(itemId)
                                finishWithResult(dur, dur, ended = true, nextRequested = true)
                            }
                        }
                    }
                })
            }

        player = exo
        playerView.player = exo
        mediaSession = MediaSession.Builder(this, exo).build()
    }

    private fun loadStreamAtIndex(index: Int) {
        val exo = player ?: return
        val stream = streamsList.getOrNull(index) ?: return
        val url = stream.optString("url", "")
        if (url.isBlank()) return

        val metaBuilder = MediaMetadata.Builder()
            .setTitle(mediaTitle)
            .setArtist("ايلين")
        if (posterUrl.startsWith("http")) {
            metaBuilder.setArtworkUri(Uri.parse(posterUrl))
        }

        val mediaItem = MediaItem.Builder()
            .setUri(url)
            .setMediaId(itemId.ifBlank { url })
            .setMediaMetadata(metaBuilder.build())
            .build()

        exo.setMediaItem(mediaItem)
        exo.prepare()
        if (resumeSeconds > 5L) {
            exo.seekTo(resumeSeconds * 1000L)
        }
        exo.playWhenReady = true
    }

    private fun showHud(text: String) {
        hudBadge.text = text
        hudBadge.visibility = View.VISIBLE
        mainHandler.removeCallbacks(hideHudRunnable)
        mainHandler.postDelayed(hideHudRunnable, 950L)
    }

    private fun seekByDelta(deltaSeconds: Long) {
        val exo = player ?: return
        val now = System.currentTimeMillis()
        val dir = if (deltaSeconds >= 0) 1 else -1
        if (dir == seekAccumDir && now - lastSeekTs < 950L) {
            seekAccumSeconds += kotlin.math.abs(deltaSeconds)
        } else {
            seekAccumDir = dir
            seekAccumSeconds = kotlin.math.abs(deltaSeconds)
        }
        lastSeekTs = now

        val target = (exo.currentPosition + deltaSeconds * 1000L)
            .coerceAtLeast(0L)
            .let { if (exo.duration > 0) it.coerceAtMost(exo.duration - 500L) else it }
        exo.seekTo(target)
        showHud(if (dir > 0) "+${'$'}seekAccumSeconds ث" else "-${'$'}seekAccumSeconds ث")
    }

    private fun adjustVolume(delta: Int) {
        val audio = getSystemService(AUDIO_SERVICE) as AudioManager
        audio.adjustStreamVolume(
            AudioManager.STREAM_MUSIC,
            if (delta > 0) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER,
            AudioManager.FLAG_SHOW_UI
        )
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_DPAD_RIGHT, KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                    if (!playerView.isControllerFullyVisible) {
                        seekByDelta(10L)
                        return true
                    }
                }
                KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_MEDIA_REWIND -> {
                    if (!playerView.isControllerFullyVisible) {
                        seekByDelta(-10L)
                        return true
                    }
                }
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                    player?.let {
                        if (it.isPlaying) {
                            it.pause()
                            showHud("إيقاف مؤقت")
                        } else {
                            it.play()
                            showHud("تشغيل")
                        }
                    }
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PLAY -> {
                    player?.play()
                    showHud("تشغيل")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                    player?.pause()
                    showHud("إيقاف مؤقت")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_NEXT -> {
                    if (hasNextEpisode) {
                        EilinTvMainActivity.emitMedia3Next(itemId)
                        finishWithResult(
                            (player?.currentPosition ?: 0L) / 1000L,
                            (player?.duration ?: 0L) / 1000L,
                            ended = false,
                            nextRequested = true
                        )
                        return true
                    }
                }
                KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                    if (!playerView.isControllerFullyVisible) {
                        player?.let {
                            if (it.isPlaying) {
                                it.pause()
                                showHud("إيقاف مؤقت")
                            } else {
                                it.play()
                                showHud("تشغيل")
                            }
                        }
                        playerView.showController()
                        return true
                    }
                }
                KeyEvent.KEYCODE_DPAD_UP -> {
                    if (!playerView.isControllerFullyVisible) {
                        adjustVolume(1)
                        return true
                    }
                }
                KeyEvent.KEYCODE_DPAD_DOWN -> {
                    if (!playerView.isControllerFullyVisible) {
                        playerView.showController()
                        return true
                    }
                }
                KeyEvent.KEYCODE_BACK -> {
                    if (playerView.isControllerFullyVisible) {
                        playerView.hideController()
                        return true
                    }
                    val cur = (player?.currentPosition ?: 0L) / 1000L
                    val dur = (player?.duration ?: 0L) / 1000L
                    finishWithResult(cur, dur, ended = false, nextRequested = false)
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    private fun finishWithResult(curSec: Long, durSec: Long, ended: Boolean, nextRequested: Boolean) {
        val data = Intent().apply {
            putExtra("id", itemId)
            putExtra("currentTime", curSec)
            putExtra("duration", durSec)
            putExtra("ended", ended)
            putExtra("nextRequested", nextRequested)
        }
        setResult(Activity.RESULT_OK, data)
        finish()
    }

    private fun hideSystemBars() {
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
                View.SYSTEM_UI_FLAG_FULLSCREEN
            )
    }

    override fun onDestroy() {
        mainHandler.removeCallbacksAndMessages(null)
        val cur = (player?.currentPosition ?: 0L) / 1000L
        val dur = (player?.duration ?: 0L) / 1000L
        if (cur > 3L) {
            EilinTvMainActivity.emitMedia3Progress(itemId, cur, dur, false)
        }
        mediaSession?.release()
        mediaSession = null
        playerView.player = null
        player?.release()
        player = null
        super.onDestroy()
    }

    companion object {
        const val EXTRA_PAYLOAD_JSON = "eilin_media3_payload_json"
        const val SEEK_STEP_MS = 10_000L
    }
}
`);
    }

    if (file === 'EilinTvMainActivity.kt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="EilinTvMainActivity.kt"');
      }
      return res.send(`// Eilin Android TV / Android Box Host Activity with Native Jetpack Media3 1.11.2 JS Bridge
// Package: ${bridge.packageName}
// Connects the Eilin Web Platform (${origin}) seamlessly with Native ExoPlayer Media3 + full D-Pad Remote Control.

package ${bridge.packageName}

import android.annotation.SuppressLint
import android.app.UiModeManager
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import ${bridge.packageName}.player.EilinMedia3PlayerActivity
import ${bridge.packageName}.sync.EilinSilentSyncWorker
import org.json.JSONObject

class EilinTvMainActivity : AppCompatActivity() {

    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeInstance = this
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#050304"))
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            isFocusable = true
            isFocusableInTouchMode = true
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                loadWithOverviewMode = true
                useWideViewPort = true
                mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
                cacheMode = WebSettings.LOAD_DEFAULT
                userAgentString = "${'$'}userAgentString EilinAndroidTV/1.0 Media3/1.11.2"
            }
            webChromeClient = object : WebChromeClient() {
                private var customView: View? = null
                private var customViewCallback: CustomViewCallback? = null

                override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                    if (view == null) return
                    customView = view
                    customViewCallback = callback
                    val decor = window.decorView as? android.widget.FrameLayout ?: return
                    decor.addView(
                        view,
                        android.widget.FrameLayout.LayoutParams(
                            android.widget.FrameLayout.LayoutParams.MATCH_PARENT,
                            android.widget.FrameLayout.LayoutParams.MATCH_PARENT
                        )
                    )
                    webView.visibility = View.GONE
                }

                override fun onHideCustomView() {
                    val view = customView ?: return
                    val decor = window.decorView as? android.widget.FrameLayout
                    decor?.removeView(view)
                    customView = null
                    customViewCallback?.onCustomViewHidden()
                    customViewCallback = null
                    webView.visibility = View.VISIBLE
                    webView.requestFocus()
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: WebView,
                    request: WebResourceRequest
                ): Boolean {
                    val host = request.url.host ?: return false
                    return if (host.contains("${new URL(origin).hostname}")) {
                        false
                    } else {
                        try {
                            startActivity(Intent(Intent.ACTION_VIEW, request.url))
                        } catch (_: Exception) {}
                        true
                    }
                }
            }
            addJavascriptInterface(Media3JsBridge(), "EilinMedia3Bridge")
        }

        setContentView(webView)
        webView.requestFocus()
        EilinSilentSyncWorker.schedule(this)
        webView.loadUrl("${origin}")
    }

    private fun isRunningOnTv(): Boolean {
        val uiModeManager = getSystemService(UI_MODE_SERVICE) as UiModeManager
        return uiModeManager.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
    }

    private fun isGoogleTvDevice(): Boolean {
        val pm = packageManager
        return isRunningOnTv() ||
            pm.hasSystemFeature("android.software.leanback") ||
            pm.hasSystemFeature("com.google.android.tv")
    }

    private fun dispatchWebKey(keyName: String) {
        val safeKey = JSONObject.quote(keyName)
        webView.evaluateJavascript(
            "window.dispatchEvent(new KeyboardEvent('keydown', { key: ${'$'}safeKey, bubbles: true, cancelable: true }));",
            null
        )
    }

    override fun onResume() {
        super.onResume()
        webView.onResume()
        webView.requestFocus()
    }

    override fun onPause() {
        webView.onPause()
        super.onPause()
    }

    inner class Media3JsBridge {
        @JavascriptInterface
        fun isAvailable(): Boolean = true

        @JavascriptInterface
        fun getVersion(): String = "1.11.2"

        @JavascriptInterface
        fun getApiVersion(): String = "4.0.0"

        @JavascriptInterface
        fun isTvDevice(): Boolean = isGoogleTvDevice()

        @JavascriptInterface
        fun play(payloadJson: String): Boolean {
            runOnUiThread {
                val intent = Intent(this@EilinTvMainActivity, EilinMedia3PlayerActivity::class.java).apply {
                    putExtra(EilinMedia3PlayerActivity.EXTRA_PAYLOAD_JSON, payloadJson)
                }
                startActivity(intent)
            }
            return true
        }
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        if (event.action == KeyEvent.ACTION_DOWN) {
            when (event.keyCode) {
                KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> {
                    dispatchWebKey("GoBack")
                    return true
                }
                KeyEvent.KEYCODE_SEARCH -> {
                    dispatchWebKey("Search")
                    return true
                }
                KeyEvent.KEYCODE_MENU -> {
                    dispatchWebKey("ContextMenu")
                    return true
                }
                KeyEvent.KEYCODE_BOOKMARK, KeyEvent.KEYCODE_STAR -> {
                    dispatchWebKey("FavoriteStore0")
                    return true
                }
                KeyEvent.KEYCODE_INFO -> {
                    dispatchWebKey("Info")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> {
                    dispatchWebKey("MediaPlayPause")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PLAY -> {
                    dispatchWebKey("MediaPlay")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PAUSE -> {
                    dispatchWebKey("MediaPause")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> {
                    dispatchWebKey("MediaFastForward")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_REWIND -> {
                    dispatchWebKey("MediaRewind")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_NEXT -> {
                    dispatchWebKey("MediaTrackNext")
                    return true
                }
                KeyEvent.KEYCODE_MEDIA_PREVIOUS -> {
                    dispatchWebKey("MediaTrackPrevious")
                    return true
                }
                KeyEvent.KEYCODE_CHANNEL_UP -> {
                    dispatchWebKey("ChannelUp")
                    return true
                }
                KeyEvent.KEYCODE_CHANNEL_DOWN -> {
                    dispatchWebKey("ChannelDown")
                    return true
                }
            }
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onDestroy() {
        if (activeInstance === this) activeInstance = null
        webView.destroy()
        super.onDestroy()
    }

    companion object {
        private var activeInstance: EilinTvMainActivity? = null

        fun emitMedia3Progress(id: String, currentTime: Long, duration: Long, ended: Boolean) {
            val host = activeInstance ?: return
            val detail = JSONObject()
                .put("id", id)
                .put("currentTime", currentTime)
                .put("duration", duration)
                .put("ended", ended)
                .toString()
            host.runOnUiThread {
                host.webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('eilin:media3-progress', { detail: ${'$'}detail }));",
                    null
                )
            }
        }

        fun emitMedia3Next(id: String) {
            val host = activeInstance ?: return
            val safeId = JSONObject.quote(id)
            host.runOnUiThread {
                host.webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('eilin:media3-next', { detail: { id: ${'$'}safeId } }));",
                    null
                )
            }
        }
    }
}
`);
    }

    if (file === 'build-media3-deps.gradle.kts') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="build-media3-deps.gradle.kts"');
      }
      return res.send(`// Eilin Android TV / TV Box Gradle Dependencies (Latest Stable Jetpack Media3 1.11.2)
// Paste inside your module build.gradle.kts -> dependencies { ... }

val media3Version = "1.11.2"

dependencies {
    // Jetpack Media3 ExoPlayer Core + Streaming Protocols
    implementation("androidx.media3:media3-exoplayer:${'$'}media3Version")
    implementation("androidx.media3:media3-exoplayer-hls:${'$'}media3Version")
    implementation("androidx.media3:media3-exoplayer-dash:${'$'}media3Version")
    implementation("androidx.media3:media3-ui:${'$'}media3Version")
    implementation("androidx.media3:media3-session:${'$'}media3Version")
    implementation("androidx.media3:media3-common:${'$'}media3Version")
    implementation("androidx.media3:media3-datasource-okhttp:${'$'}media3Version")

    // Android TV Leanback + Networking + Silent Background Sync
    implementation("androidx.leanback:leanback:1.0.0")
    implementation("androidx.work:work-runtime-ktx:2.10.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
}
`);
    }

    if (file === 'AndroidManifest-TV-snippet.xml') {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="AndroidManifest-TV-snippet.xml"');
      }
      return res.send(`<!-- Eilin Android TV / Android TV Box Manifest Configuration -->
<!-- Merge these lines into app/src/main/AndroidManifest.xml -->

<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
<uses-permission android:name="android.permission.WAKE_LOCK" />

<!-- Enable installation on ALL Android Phones, Tablets, Android TV & Google TV Boxes -->
<uses-feature android:name="android.software.leanback" android:required="false" />
<uses-feature android:name="android.hardware.touchscreen" android:required="false" />
<uses-feature android:name="android.hardware.faketouch" android:required="false" />
<uses-feature android:name="android.hardware.dpad" android:required="false" />

<application
    android:hardwareAccelerated="true"
    android:usesCleartextTraffic="false"
    android:supportsRtl="true"
    android:banner="@drawable/tv_banner">

    <!-- Main Host Activity (WebView + Native Media3 JS Bridge + Google TV & Android TV Remote) -->
    <activity
        android:name=".EilinTvMainActivity"
        android:exported="true"
        android:configChanges="keyboard|keyboardHidden|navigation|orientation|screenSize|screenLayout|smallestScreenSize|uiMode"
        android:screenOrientation="unspecified">
        <intent-filter>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
            <category android:name="android.intent.category.LEANBACK_LAUNCHER" />
        </intent-filter>
    </activity>

    <!-- Native Jetpack Media3 1.11.2 ExoPlayer Activity -->
    <activity
        android:name=".player.EilinMedia3PlayerActivity"
        android:exported="false"
        android:launchMode="singleTop"
        android:supportsPictureInPicture="true"
        android:configChanges="keyboard|keyboardHidden|navigation|orientation|screenSize|screenLayout|smallestScreenSize|uiMode"
        android:screenOrientation="landscape"
        android:theme="@style/Theme.AppCompat.NoActionBar" />
</application>
`);
    }

    return res.status(404).json({ok: false, error: 'Android SDK file not found'});
  });

  // Permanent single X-API-Key guard for all Android Bridge data endpoints
  router.use((req, res, next) => {
    const headerApi = String(req.get('x-api-key') || '').trim();
    const headerAndroid = String(req.get('x-android-key') || '').trim();
    const authHeader = String(req.get('authorization') || '').trim();
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const queryToken = String(req.query.api_key || req.query.token || '').trim();
    const provided = headerApi || headerAndroid || bearer || queryToken;

    const validPermanent = provided ? deps.verifyPermanentApiKey(provided) : false;
    const validLegacy = provided ? deps.verifyAndroidBridgeToken(provided) : false;
    const globalApiKey = (process.env.EILIN_API_KEY || '').trim();
    const validGlobal = globalApiKey && provided ? safeEqualKey(provided, globalApiKey) : false;

    if (!validPermanent && !validLegacy && !validGlobal) {
      return res.status(401).json({
        ok: false,
        error: 'مفتاح X-API-Key الدائم غير صالح أو مفقود. انسخه من لوحة التحكم /eileen.',
      });
    }
    next();
  });

  function buildManifest(origin: string) {
    const settings = deps.getSiteSettings();
    const bridge = deps.getAndroidBridgeSettings();
    const revision = deps.getPlatformRevision();
    return {
      revision,
      packageName: bridge.packageName,
      minVersionCode: bridge.minVersionCode,
      silentSyncIntervalMinutes: bridge.silentSyncIntervalMinutes,
      otaBanner: bridge.otaBanner || settings.externalAppBanner,
      branding: {
        siteName: settings.siteName,
        tagline: settings.tagline,
        logoUrl:
          makeAbs(origin, settings.logoUrl) ||
          `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
        watermarkLogoUrl:
          makeAbs(origin, settings.logoUrl) ||
          `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
        icon512Url: `${origin}/assets/eilin-icon-512.png`,
        icon192Url: `${origin}/assets/eilin-icon-192.png`,
        splashBackdropUrl: `${origin}/assets/splash-backdrop-4k.jpg`,
      },
      intro: {
        enabled: settings.introEnabled,
        durationMs: settings.introDurationMs,
        subtitle: settings.introSubtitle,
        effect: settings.introEffect || 'cinema-zoom',
      },
      player: {
        engine: 'jetpack-media3',
        media3Version: '1.11.2',
        jsBridgeName: 'EilinMedia3Bridge',
        fullDpadRemoteControl: true,
        seekStepSeconds: 10,
        autoPlayNextEpisode: settings.autoPlayNextEpisode,
        showWatermark: settings.showPlayerWatermark,
        watermarkPosition: settings.watermarkPosition,
        watermarkLogoUrl:
          makeAbs(origin, settings.logoUrl) ||
          `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
        logoEffect: settings.playerLogoEffect || 'cinema-pulse',
        logoSpeed: settings.playerLogoSpeed ?? 1,
        logoSize: settings.playerLogoSize || 'md',
        logoOpacity: settings.playerLogoOpacity ?? 0.92,
        logoFrame: settings.playerLogoFrame || 'rounded',
        logoText: settings.logoText || null,
        embedUrlTemplate: `${origin}/?embed=1&id={id}`,
      },
      theme: {
        background: '#050304',
        surface: '#12080A',
        accentCrimson: '#E50914',
        accentRed: '#FF1E2D',
      },
    };
  }

  router.get('/manifest', (req, res) => {
    const origin = sanitizeOrigin(req);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ok: true, data: buildManifest(origin)});
  });

  // Silent Differential Sync Endpoint for Android App
  router.get('/silent-sync', async (req, res) => {
    const origin = sanitizeOrigin(req);
    const revision = deps.getPlatformRevision();
    const since = Number(req.query.since || 0);
    const forceRefresh = req.query.refresh === '1';
    const bridge = deps.getAndroidBridgeSettings();

    if (!forceRefresh && since > 0 && since === revision) {
      res.setHeader('Cache-Control', 'no-cache');
      return res.json({
        ok: true,
        changed: false,
        revision,
        syncIntervalMinutes: bridge.silentSyncIntervalMinutes,
      });
    }

    try {
      const catalog = await deps.loadHomeCatalog(forceRefresh);
      const manifest = buildManifest(origin);
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        ok: true,
        changed: true,
        revision,
        syncIntervalMinutes: bridge.silentSyncIntervalMinutes,
        manifest,
        catalog: {
          dailyDate: catalog.dailyDate || null,
          fetchedAt: catalog.fetchedAt,
          featured: catalog.featured.map((i) => formatAndroidItem(i, origin)),
          latestEpisodes: catalog.latestEpisodes.map((i) => formatAndroidItem(i, origin)),
          movies: catalog.movies.map((i) => formatAndroidItem(i, origin)),
          series: catalog.allSeries.map((i) => formatAndroidItem(i, origin)),
          completedSeries: catalog.completedSeries.map((i) => formatAndroidItem(i, origin)),
          customSections: (catalog.customSections || []).map((sec) => ({
            id: sec.id,
            title: sec.title,
            subtitle: sec.subtitle || '',
            sourceName: sec.sourceName || 'ايلين',
            items: sec.items.map((i) => formatAndroidItem(i, origin)),
          })),
        },
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر إتمام المزامنة الصامتة حالياً'});
    }
  });

  // Live SSE Real-Time Push Stream for Android (instant sync notification whenever anything changes)
  router.get('/live', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const origin = sanitizeOrigin(req);
    const includeSnapshot = req.query.includeData === '1' || req.query.withCatalog === '1';
    deps.onLiveClientChange?.(1);

    const push = (evName: string, payload: unknown) => {
      try {
        res.write(`event: ${evName}\ndata: ${JSON.stringify(payload)}\n\n`);
      } catch {
        // Closed socket
      }
    };

    push('ready', {
      ok: true,
      revision: deps.getPlatformRevision(),
      timestamp: Date.now(),
      syncUrl: `${origin}/api/android/silent-sync`,
    });

    const unsub = deps.subscribePlatformUpdates((ev) => {
      if (!includeSnapshot) {
        push('sync', {...ev, syncUrl: `${origin}/api/android/silent-sync`});
        return;
      }
      void deps
        .loadHomeCatalog(false)
        .then((catalog) => {
          push('sync', {
            ...ev,
            catalog: {
              featured: catalog.featured.slice(0, 12).map((i) => formatAndroidItem(i, origin)),
              latestEpisodes: catalog.latestEpisodes.slice(0, 24).map((i) => formatAndroidItem(i, origin)),
              movies: catalog.movies.slice(0, 24).map((i) => formatAndroidItem(i, origin)),
              series: catalog.allSeries.slice(0, 24).map((i) => formatAndroidItem(i, origin)),
            },
          });
        })
        .catch(() => {
          push('sync', ev);
        });
    });

    const ping = setInterval(() => {
      try {
        res.write(`: ping ${Date.now()}\n\n`);
      } catch {
        // Closed socket
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(ping);
      unsub();
      deps.onLiveClientChange?.(-1);
      res.end();
    });
  });

  function decodeItemUrl(pathId?: string, queryUrl?: unknown): string | null {
    const rawUrl = typeof queryUrl === 'string' ? queryUrl.trim() : '';
    if (rawUrl) return deps.isAllowedUrl(rawUrl) ? rawUrl : null;
    const rawId = (pathId || '').trim();
    if (!rawId || rawId.length > 2048) return null;
    try {
      const decoded = Buffer.from(rawId, 'base64url').toString('utf8').trim();
      return deps.isAllowedUrl(decoded) ? decoded : null;
    } catch {
      return null;
    }
  }

  router.get('/series/:id', async (req, res) => {
    const targetUrl = decodeItemUrl(String(req.params.id || ''), req.query.url);
    if (!targetUrl) return res.status(400).json({ok: false, error: 'معرف المسلسل غير صالح'});
    try {
      const origin = sanitizeOrigin(req);
      const detail = await deps.loadSeriesDetail(targetUrl);
      const absCover = makeAbs(origin, detail.cover);
      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          cover: absCover,
          coverProxyUrl: proxyImg(origin, absCover),
          story: detail.story || '',
          cast: detail.cast,
          castLinks: detail.castLinks || [],
          seasons: (detail.seasons || []).map((s) => ({
            number: s.number,
            label: s.label,
            episodes: s.episodes.map((ep) => formatAndroidItem(ep, origin)),
          })),
          episodes: detail.episodes.map((ep) => formatAndroidItem(ep, origin)),
        },
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر جلب تفاصيل المسلسل'});
    }
  });

  router.get('/stream-bundle/:id', async (req, res) => {
    const targetUrl = decodeItemUrl(String(req.params.id || ''), req.query.url);
    if (!targetUrl) return res.status(400).json({ok: false, error: 'معرف الحلقة أو الفيلم غير صالح'});
    try {
      const origin = sanitizeOrigin(req);
      const refresh = req.query.refresh === '1';
      const [detail, rawStreams] = await Promise.all([
        deps.loadWatchDetail(targetUrl, refresh),
        deps.resolveUnifiedStreams(targetUrl, refresh),
      ]);
      const streams = rawStreams.map((s) => formatAndroidStream(s, origin));
      const bestDirect = streams.find((s) => s.isDirectPlayable && s.playbackUrl) || null;
      const embedFallback = streams.find((s) => s.requiresWebView && s.playbackUrl) || null;
      const absPoster = makeAbs(origin, detail.poster);
      const settings = deps.getSiteSettings();

      res.json({
        ok: true,
        data: {
          id: Buffer.from(detail.url).toString('base64url'),
          title: detail.title,
          type: detail.type,
          poster: absPoster,
          posterProxyUrl: proxyImg(origin, absPoster),
          story: detail.story || '',
          cast: detail.cast,
          episodeNumber: detail.episodeNumber || null,
          prevEpisode: detail.prevEpisode ? formatAndroidItem(detail.prevEpisode, origin) : null,
          nextEpisode: detail.nextEpisode ? formatAndroidItem(detail.nextEpisode, origin) : null,
          episodes: detail.episodes.map((ep) => formatAndroidItem(ep, origin)),
          embedPlayerUrl: `${origin}/?embed=1&id=${encodeURIComponent(Buffer.from(detail.url).toString('base64url'))}`,
          playerBrand: {
            watermarkLogoUrl:
              makeAbs(origin, settings.logoUrl) ||
              `${origin}/assets/aistudio/file_00000000a114821089089d9237c36560_37d14d80.png`,
            showWatermark: settings.showPlayerWatermark,
            watermarkPosition: settings.watermarkPosition,
            logoEffect: settings.playerLogoEffect || 'cinema-pulse',
            logoSpeed: settings.playerLogoSpeed ?? 1,
            logoSize: settings.playerLogoSize || 'md',
            logoOpacity: settings.playerLogoOpacity ?? 0.92,
            logoFrame: settings.playerLogoFrame || 'rounded',
            logoText: settings.logoText || null,
            autoPlayNextEpisode: settings.autoPlayNextEpisode,
          },
          primary: bestDirect || streams[0] || null,
          bestDirectStream: bestDirect,
          embedFallback,
          streams,
        },
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر تجهيز حزمة البث للأندرويد'});
    }
  });

  router.get('/catalog/:category', async (req, res) => {
    const category = String(req.params.category || 'latest') as CatalogCategory;
    if (!VALID_CATEGORIES.has(category)) {
      return res.status(400).json({ok: false, error: 'Invalid category'});
    }
    const page = Math.max(1, Math.min(50, parseInt(String(req.query.page || '1'), 10) || 1));
    try {
      const origin = sanitizeOrigin(req);
      const items = await deps.loadCatalogPage(category, page);
      res.json({
        ok: true,
        page,
        items: items.map((i) => formatAndroidItem(i, origin)),
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر جلب القسم'});
    }
  });

  router.get('/search', async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 120);
    if (!q) return res.status(400).json({ok: false, error: 'Missing query q'});
    try {
      const origin = sanitizeOrigin(req);
      const items = await deps.searchCatalog(q);
      res.json({
        ok: true,
        query: q,
        items: items.map((i) => formatAndroidItem(i, origin)),
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر إتمام البحث'});
    }
  });

  router.get('/actor', async (req, res) => {
    const name = String(req.query.name || '').trim().slice(0, 120);
    const actorUrl = String(req.query.url || '').trim() || undefined;
    if (!name || !deps.findActorWorks) {
      return res.status(400).json({ok: false, error: 'اسم الممثل مطلوب'});
    }
    try {
      const origin = sanitizeOrigin(req);
      const result = await deps.findActorWorks(name, actorUrl);
      res.json({
        ok: true,
        name: result.name,
        total: result.total,
        seriesCount: result.seriesCount,
        moviesCount: result.moviesCount,
        works: result.works.map((i) => formatAndroidItem(i, origin)),
      });
    } catch {
      res.status(502).json({ok: false, error: 'تعذر جلب أعمال الممثل'});
    }
  });

  return router;
}
