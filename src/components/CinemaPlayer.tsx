import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import Artplayer from 'artplayer';
import Hls from 'hls.js';
import {
  Maximize,
  Minimize,
  RefreshCw,
  SkipForward,
  X,
} from 'lucide-react';
import type {
  LogoTextConfig,
  PlayerLogoFrame,
  PlayerLogoSize,
  ResolvedStream,
  WatchServer,
  WatermarkPosition,
} from '../types.ts';
import {PlayerWatermark} from './PlayerWatermark.tsx';

interface CinemaPlayerProps {
  episodeUrl: string;
  title: string;
  poster: string;
  servers: WatchServer[];
  initialTime?: number;
  externalLoading?: boolean;
  hasNextEpisode?: boolean;
  nextEpisodeTitle?: string;
  autoPlayNext?: boolean;
  showWatermark?: boolean;
  watermarkPosition?: WatermarkPosition;
  logoUrl?: string;
  logoEffectId?: string;
  logoSpeed?: number;
  logoSize?: PlayerLogoSize;
  logoOpacity?: number;
  logoFrame?: PlayerLogoFrame;
  logoText?: LogoTextConfig;
  onNextEpisode?: () => void;
  onRefreshServers?: () => void;
  onProgress?: (currentTime: number, duration: number) => void;
}

interface WakeLockSentinelLike {
  released?: boolean;
  release: () => Promise<void>;
}

interface VideoFrameRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function computeVideoFrameRect(
  container: HTMLElement | null,
  video: HTMLVideoElement | null,
): VideoFrameRect | null {
  if (!container) return null;
  const cr = container.getBoundingClientRect();
  if (cr.width <= 0 || cr.height <= 0) return null;

  if (!video) {
    return {top: 0, left: 0, width: cr.width, height: cr.height};
  }

  const vr = video.getBoundingClientRect();
  const baseLeft = vr.width > 0 ? vr.left - cr.left : 0;
  const baseTop = vr.height > 0 ? vr.top - cr.top : 0;
  const boxW = vr.width > 0 ? vr.width : cr.width;
  const boxH = vr.height > 0 ? vr.height : cr.height;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) {
    return {top: baseTop, left: baseLeft, width: boxW, height: boxH};
  }

  const objectFit =
    typeof window !== 'undefined' ? window.getComputedStyle(video).objectFit : 'contain';

  if (objectFit === 'fill' || objectFit === 'cover') {
    return {top: baseTop, left: baseLeft, width: boxW, height: boxH};
  }

  const boxRatio = boxW / boxH;
  const videoRatio = vw / vh;
  let renderW = boxW;
  let renderH = boxH;
  let offsetX = 0;
  let offsetY = 0;

  if (objectFit === 'none') {
    renderW = vw;
    renderH = vh;
    offsetX = (boxW - renderW) / 2;
    offsetY = (boxH - renderH) / 2;
  } else if (objectFit === 'scale-down') {
    const scale = Math.min(1, boxW / vw, boxH / vh);
    renderW = vw * scale;
    renderH = vh * scale;
    offsetX = (boxW - renderW) / 2;
    offsetY = (boxH - renderH) / 2;
  } else {
    // Default 'contain' (letterbox in portrait fullscreen, pillarbox in ultrawide landscape)
    if (videoRatio > boxRatio) {
      renderW = boxW;
      renderH = boxW / videoRatio;
      offsetY = (boxH - renderH) / 2;
    } else {
      renderH = boxH;
      renderW = boxH * videoRatio;
      offsetX = (boxW - renderW) / 2;
    }
  }

  return {
    top: Math.max(0, baseTop + offsetY),
    left: Math.max(0, baseLeft + offsetX),
    width: Math.max(1, renderW),
    height: Math.max(1, renderH),
  };
}

const ARABIC_I18N = {
  en: {
    'Video Info': 'معلومات الفيديو',
    Close: 'إغلاق',
    'Video Load Failed': 'تعذر تحميل الفيديو',
    Volume: 'مستوى الصوت',
    Play: 'تشغيل',
    Pause: 'إيقاف مؤقت',
    Rate: 'سرعة التشغيل',
    Mute: 'كتم الصوت',
    'Video Flip': 'قلب الصورة',
    Horizontal: 'أفقي',
    Vertical: 'عمودي',
    Reconnect: 'إعادة الاتصال',
    'Show Setting': 'الإعدادات',
    'Hide Setting': 'إخفاء الإعدادات',
    Normal: 'عادي',
    'Open Setting': 'الإعدادات',
    'Fullscreen': 'ملء الشاشة',
    'Exit Fullscreen': 'إنهاء ملء الشاشة',
    'Web Fullscreen': 'شاشة كاملة للويب',
    'Exit Web Fullscreen': 'تصغير الشاشة',
    'Mini Player': 'نافذة مصغرة',
    'PIP Mode': 'نافذة عائمة',
    'Exit PIP Mode': 'إغلاق النافذة العائمة',
    'PIP Not Supported': 'غير مدعوم على هذا الجهاز',
    'Fullscreen Not Supported': 'ملء الشاشة غير مدعوم',
    'Subtitle Offset': 'توقيت الترجمة',
    'Last Seen': 'آخر موضع',
    'Jump Play': 'متابعة',
    AirPlay: 'بث AirPlay',
    'AirPlay Not Available': 'AirPlay غير متاح',
    'Aspect Ratio': 'أبعاد الشاشة',
    Default: 'افتراضي',
    'Play Speed': 'سرعة التشغيل',
    'Switch Video': 'تبديل الفيديو',
    'Switch Subtitle': 'الترجمة',
    Quality: 'دقة العرض',
    Auto: 'تلقائي',
    Screenshot: 'لقطة شاشة',
    Lock: 'قفل اللمس',
    Unlock: 'فك القفل',
  },
};

function formatQualityLabel(height?: number, idx = 0): string {
  if (!height) return `جودة ${idx + 1}`;
  if (height >= 2160) return '4K · 2160p';
  if (height >= 1440) return '2K · 1440p';
  if (height >= 1080) return 'Full HD · 1080p';
  if (height >= 720) return 'HD · 720p';
  return `${height}p`;
}

function detectIosTouchDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return (
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function detectEmbeddedContext(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function CinemaPlayer({
  episodeUrl,
  title,
  poster,
  servers,
  initialTime = 0,
  externalLoading = false,
  hasNextEpisode = false,
  nextEpisodeTitle,
  autoPlayNext = true,
  showWatermark = true,
  watermarkPosition = 'top-right',
  logoUrl,
  logoEffectId,
  logoSpeed,
  logoSize,
  logoOpacity,
  logoFrame,
  logoText,
  onNextEpisode,
  onRefreshServers,
  onProgress,
}: CinemaPlayerProps) {
  const outerRef = useRef<HTMLDivElement>(null);
  const artMountRef = useRef<HTMLDivElement>(null);
  const artRef = useRef<Artplayer | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [watermarkTarget, setWatermarkTarget] = useState<HTMLElement | null>(null);
  const [videoFrameRect, setVideoFrameRect] = useState<VideoFrameRect | null>(null);

  const restoredSeekRef = useRef(false);
  const resumePositionRef = useRef(initialTime);
  const lastSavedTickRef = useRef(-1);
  const retriedUnifiedRef = useRef(false);
  const hlsRecoveryCountRef = useRef({network: 0, media: 0});
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const serversRef = useRef(servers);
  serversRef.current = servers;
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onNextEpisodeRef = useRef(onNextEpisode);
  onNextEpisodeRef.current = onNextEpisode;
  const autoPlayNextRef = useRef(autoPlayNext);
  autoPlayNextRef.current = autoPlayNext;
  const hasNextRef = useRef(hasNextEpisode);
  hasNextRef.current = hasNextEpisode;
  const titleRef = useRef(title);
  titleRef.current = title;
  const posterRef = useRef(poster);
  posterRef.current = poster;

  // Unified stream queue resolved silently on the server
  const [streams, setStreams] = useState<ResolvedStream[]>([]);
  const [streamIdx, setStreamIdx] = useState(0);
  const [loadingStream, setLoadingStream] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [forceProxy, setForceProxy] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isEmbedFullscreen, setIsEmbedFullscreen] = useState(false);
  const [autoNextCountdown, setAutoNextCountdown] = useState<number | null>(null);
  const [isIosDevice] = useState(() => detectIosTouchDevice());

  const activeStream = streams[streamIdx] || null;
  const isLoading = loadingStream || externalLoading;
  const showingIframe = Boolean(
    activeStream && !isLoading && !streamError && activeStream.mode === 'iframe',
  );
  const iframeSrc = activeStream?.embedUrl || activeStream?.url || '';

  // Reset state cleanly when switching episodes
  useEffect(() => {
    resumePositionRef.current = initialTime;
    restoredSeekRef.current = false;
    lastSavedTickRef.current = -1;
    retriedUnifiedRef.current = false;
    hlsRecoveryCountRef.current = {network: 0, media: 0};
    setStreams([]);
    setStreamIdx(0);
    setStreamError(null);
    setForceProxy(false);
    setIsPlaying(false);
    setAutoNextCountdown(null);
    setVideoFrameRect(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeUrl]);

  // Keep screen awake while actively watching
  useEffect(() => {
    const nav = navigator as Navigator & {
      wakeLock?: {request: (type: 'screen') => Promise<WakeLockSentinelLike>};
    };
    const releaseLock = () => {
      if (wakeLockRef.current && !wakeLockRef.current.released) {
        wakeLockRef.current.release().catch(() => {});
      }
      wakeLockRef.current = null;
    };
    if (!isPlaying || !nav.wakeLock) {
      releaseLock();
      return;
    }
    let cancelled = false;
    const acquire = async () => {
      try {
        const sentinel = await nav.wakeLock!.request('screen');
        if (cancelled) {
          sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
      } catch {
        // Unsupported or blocked by battery saver
      }
    };
    void acquire();
    const onVis = () => {
      if (document.visibilityState === 'visible' && isPlaying && !cancelled) {
        void acquire();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVis);
      releaseLock();
    };
  }, [isPlaying]);

  // Silent automatic background stream freshness check every 4 minutes
  useEffect(() => {
    if (!onRefreshServers) return;
    const timer = window.setInterval(() => {
      onRefreshServers();
    }, 4 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [onRefreshServers]);

  // Resolve unified ad-free stream queue
  useEffect(() => {
    if (!episodeUrl || externalLoading) {
      setLoadingStream(true);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoadingStream(true);
    setStreamError(null);
    setForceProxy(false);

    (async () => {
      try {
        const refreshParam = refreshNonce > 0 ? '&refresh=1' : '';
        const res = await fetch(
          `/api/resolve-unified?url=${encodeURIComponent(episodeUrl)}${refreshParam}`,
          {signal: controller.signal},
        );
        if (!res.ok) throw new Error('تعذر تجهيز البث');
        const data: {streams?: ResolvedStream[]} = await res.json();
        if (cancelled) return;

        const list = (data.streams || []).filter((s) => s.mode !== 'unavailable');
        if (list.length > 0) {
          setStreams(list);
          setStreamIdx(0);
          setLoadingStream(false);
          return;
        }

        const fallbackServers = serversRef.current;
        if (fallbackServers.length > 0) {
          const fallbackRes = await fetch(
            `/api/resolve-server?name=${encodeURIComponent(fallbackServers[0].name)}&id=${encodeURIComponent(fallbackServers[0].id)}${refreshParam}`,
            {signal: controller.signal},
          );
          if (fallbackRes.ok) {
            const single: ResolvedStream = await fallbackRes.json();
            if (!cancelled && single.mode !== 'unavailable') {
              setStreams([single]);
              setStreamIdx(0);
              setLoadingStream(false);
              return;
            }
          }
        }

        if (!cancelled) {
          setStreamError('تعذر تشغيل البث حالياً، يرجى إعادة المحاولة.');
          setLoadingStream(false);
        }
      } catch (err) {
        if (cancelled || (err instanceof DOMException && err.name === 'AbortError')) return;
        setStreamError('تعذر الاتصال بمصدر البث حالياً، يرجى إعادة المحاولة.');
        setLoadingStream(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [episodeUrl, externalLoading, refreshNonce]);

  const advanceSilentFailover = useCallback(() => {
    setForceProxy(false);
    hlsRecoveryCountRef.current = {network: 0, media: 0};
    setStreamIdx((prev) => {
      if (prev + 1 < streams.length) {
        return prev + 1;
      }
      if (!retriedUnifiedRef.current) {
        retriedUnifiedRef.current = true;
        setRefreshNonce((n) => n + 1);
        return 0;
      }
      setStreamError('تعذر تشغيل البث حالياً، يرجى الضغط على تحديث البث.');
      setLoadingStream(false);
      return prev;
    });
  }, [streams.length]);

  const advanceFailoverRef = useRef(advanceSilentFailover);
  advanceFailoverRef.current = advanceSilentFailover;

  // Automatic next-episode countdown timer
  useEffect(() => {
    if (autoNextCountdown === null) return;
    if (autoNextCountdown <= 0) {
      setAutoNextCountdown(null);
      onNextEpisodeRef.current?.();
      return;
    }
    const timer = window.setTimeout(() => {
      setAutoNextCountdown((c) => (c !== null ? c - 1 : null));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [autoNextCountdown]);

  // Mount Artplayer v5.4.0 with HLS.js / native Apple AVFoundation HLS / MP4 engine
  useEffect(() => {
    const mountEl = artMountRef.current;
    if (
      !mountEl ||
      !activeStream ||
      isLoading ||
      showingIframe ||
      activeStream.mode === 'iframe' ||
      activeStream.mode === 'unavailable'
    ) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (artRef.current) {
        artRef.current.destroy(true);
        artRef.current = null;
      }
      setWatermarkTarget(null);
      return;
    }

    const useProxyNow = Boolean(activeStream.preferProxy || forceProxy);
    const streamUrl =
      activeStream.mode === 'hls' && useProxyNow && activeStream.proxyUrl
        ? activeStream.proxyUrl
        : activeStream.url;

    const resumeAt = resumePositionRef.current;
    let activeHls: Hls | null = null;

    const art = new Artplayer({
      container: mountEl,
      url: streamUrl,
      type: activeStream.mode === 'hls' ? 'm3u8' : 'mp4',
      poster: posterRef.current || '',
      theme: '#E50914',
      lang: 'en',
      i18n: ARABIC_I18N,
      volume: 1,
      autoplay: true,
      autoSize: false,
      autoMini: false,
      loop: false,
      flip: true,
      playbackRate: true,
      aspectRatio: true,
      screenshot: false,
      setting: true,
      hotkey: true,
      pip: true,
      mutex: true,
      backdrop: true,
      fullscreen: true,
      fullscreenWeb: true,
      miniProgressBar: true,
      playsInline: true,
      lock: true,
      gesture: true,
      fastForward: true,
      autoPlayback: false,
      autoOrientation: !detectEmbeddedContext(),
      airplay: false,
      moreVideoAttr: {
        playsInline: true,
        preload: 'auto',
      },
      customType: {
        m3u8(video: HTMLVideoElement, url: string, player: Artplayer) {
          if (hlsRef.current) {
            hlsRef.current.destroy();
            hlsRef.current = null;
          }
          hlsRecoveryCountRef.current = {network: 0, media: 0};

          // Prefer native hardware-accelerated Apple AVFoundation HLS on iOS/iPadOS touch devices
          const preferNativeAppleHls =
            isIosDevice && Boolean(video.canPlayType('application/vnd.apple.mpegurl'));

          if (!preferNativeAppleHls && Hls.isSupported()) {
            const hls = new Hls({
              enableWorker: true,
              lowLatencyMode: false,
              startPosition: resumeAt > 8 ? resumeAt : -1,
              startLevel: -1,
              abrEwmaDefaultEstimate: 2_800_000,
              abrBandWidthFactor: 0.9,
              abrBandWidthUpFactor: 0.78,
              capLevelToPlayerSize: false,
              capLevelOnFPSDrop: true,
              maxBufferLength: 24,
              maxMaxBufferLength: 60,
              backBufferLength: 30,
              maxBufferHole: 0.5,
              highBufferWatchdogPeriod: 2,
              nudgeOffset: 0.15,
              nudgeMaxRetry: 5,
              fragLoadingTimeOut: 20000,
              fragLoadingMaxRetry: 5,
              fragLoadingRetryDelay: 800,
              manifestLoadingTimeOut: 15000,
              manifestLoadingMaxRetry: 4,
              levelLoadingTimeOut: 15000,
              levelLoadingMaxRetry: 4,
              startFragPrefetch: true,
            });
            activeHls = hls;
            hlsRef.current = hls;
            hls.loadSource(url);
            hls.attachMedia(video);

            hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
              if (data.levels.length > 1) {
                const qualityChoices = [
                  {
                    default: true,
                    html: 'تلقائي (ذكي)',
                    level: -1,
                  },
                  ...data.levels
                    .map((lvl, idx) => ({
                      level: idx,
                      height: lvl.height || 0,
                      html: formatQualityLabel(lvl.height, idx),
                    }))
                    .sort((a, b) => b.height - a.height),
                ];

                player.setting.add({
                  html: 'دقة العرض',
                  tooltip: 'تلقائي',
                  width: 220,
                  selector: qualityChoices.map((item) => ({
                    default: item.level === -1,
                    html: item.html,
                    level: item.level,
                  })),
                  onSelect(selector) {
                    const selected = selector as {html: string; level?: number};
                    if (hlsRef.current && typeof selected.level === 'number') {
                      hlsRef.current.currentLevel = selected.level;
                    }
                    return selected.html;
                  },
                });
              }

              restoredSeekRef.current = true;
              player.play().catch(() => {});
            });

            hls.on(Hls.Events.ERROR, (_evt, data) => {
              if (!data.fatal) return;

              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                if (hlsRecoveryCountRef.current.network < 2) {
                  hlsRecoveryCountRef.current.network += 1;
                  window.setTimeout(() => {
                    if (hlsRef.current === hls) hls.startLoad();
                  }, 600);
                  return;
                }
                if (!useProxyNow && activeStream.proxyUrl) {
                  setForceProxy(true);
                  return;
                }
              } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                if (hlsRecoveryCountRef.current.media < 2) {
                  hlsRecoveryCountRef.current.media += 1;
                  hls.recoverMediaError();
                  return;
                }
                if (hlsRecoveryCountRef.current.media === 2) {
                  hlsRecoveryCountRef.current.media += 1;
                  hls.swapAudioCodec();
                  hls.recoverMediaError();
                  return;
                }
              }

              hls.destroy();
              hlsRef.current = null;
              advanceFailoverRef.current();
            });
            return;
          }

          if (video.canPlayType('application/vnd.apple.mpegurl')) {
            video.src = activeStream.proxyUrl || url;
            video.addEventListener(
              'loadedmetadata',
              () => {
                if (
                  !restoredSeekRef.current &&
                  resumeAt > 8 &&
                  Number.isFinite(video.duration) &&
                  video.duration > resumeAt + 8
                ) {
                  try {
                    video.currentTime = resumeAt;
                  } catch {
                    // Ignore seek before ready
                  }
                }
                restoredSeekRef.current = true;
                video.play().catch(() => {});
              },
              {once: true},
            );
            return;
          }

          advanceFailoverRef.current();
        },
      },
    });

    artRef.current = art;
    const playerEl = art.template.$player;
    const videoEl = art.video;
    setWatermarkTarget(playerEl);

    let settledTimers: number[] = [];
    const clearSettledTimers = () => {
      for (const id of settledTimers) window.clearTimeout(id);
      settledTimers = [];
    };

    const syncVideoRect = () => {
      const next = computeVideoFrameRect(playerEl, videoEl);
      if (!next) return;
      setVideoFrameRect((prev) => {
        if (
          prev &&
          Math.abs(prev.top - next.top) < 0.5 &&
          Math.abs(prev.left - next.left) < 0.5 &&
          Math.abs(prev.width - next.width) < 0.5 &&
          Math.abs(prev.height - next.height) < 0.5
        ) {
          return prev;
        }
        return next;
      });
    };

    const scheduleSettledSync = () => {
      syncVideoRect();
      clearSettledTimers();
      settledTimers = [
        window.setTimeout(syncVideoRect, 60),
        window.setTimeout(syncVideoRect, 180),
        window.setTimeout(syncVideoRect, 360),
      ];
    };

    scheduleSettledSync();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleSettledSync) : null;
    if (resizeObserver) {
      resizeObserver.observe(playerEl);
      resizeObserver.observe(videoEl);
    }

    const onVideoLayoutEvent = () => scheduleSettledSync();
    videoEl.addEventListener('loadedmetadata', onVideoLayoutEvent);
    videoEl.addEventListener('loadeddata', onVideoLayoutEvent);
    videoEl.addEventListener('resize', onVideoLayoutEvent);
    window.addEventListener('resize', onVideoLayoutEvent);
    window.addEventListener('orientationchange', onVideoLayoutEvent);
    document.addEventListener('fullscreenchange', onVideoLayoutEvent);
    document.addEventListener('webkitfullscreenchange', onVideoLayoutEvent);

    art.on('resize', scheduleSettledSync);
    art.on('aspectRatio', scheduleSettledSync);
    art.on('fullscreenWeb', scheduleSettledSync);

    art.on('ready', () => {
      try {
        art.video.disableRemotePlayback = true;
        art.video.removeAttribute('x-webkit-airplay');
      } catch {
        // Ignore attribute error
      }
      scheduleSettledSync();
      if (
        !restoredSeekRef.current &&
        resumeAt > 8 &&
        Number.isFinite(art.duration) &&
        art.duration > resumeAt + 8
      ) {
        art.seek = resumeAt;
      }
      restoredSeekRef.current = true;
      art.play().catch(() => {});
    });

    art.on('play', () => {
      setIsPlaying(true);
      setAutoNextCountdown(null);
    });

    art.on('pause', () => {
      setIsPlaying(false);
    });

    art.on('video:timeupdate', () => {
      const now = art.currentTime;
      const dur = art.duration || 0;
      if (now > 5) resumePositionRef.current = now;
      const bucket = Math.floor(now / 5);
      if (now >= 3 && bucket > lastSavedTickRef.current) {
        lastSavedTickRef.current = bucket;
        onProgressRef.current?.(now, dur);
      }
    });

    art.on('video:ended', () => {
      setIsPlaying(false);
      if (autoPlayNextRef.current && hasNextRef.current && onNextEpisodeRef.current) {
        setAutoNextCountdown(4);
      }
    });

    art.on('error', () => {
      if (activeStream.mode === 'hls' && !useProxyNow && activeStream.proxyUrl) {
        setForceProxy(true);
      } else {
        advanceFailoverRef.current();
      }
    });

    // Lock landscape orientation cleanly on Android/supported top-level browsers (skip in sandboxed iframes)
    art.on('fullscreen', (state: boolean) => {
      scheduleSettledSync();
      if (detectEmbeddedContext()) return;
      try {
        const orientation = screen.orientation as ScreenOrientation & {
          lock?: (o: string) => Promise<void>;
        };
        if (state) {
          const lockPromise = orientation?.lock?.('landscape');
          if (lockPromise && typeof lockPromise.catch === 'function') {
            lockPromise.catch(() => {});
          }
        } else {
          orientation?.unlock?.();
        }
      } catch {
        // Orientation lock unsupported or blocked by sandbox policy
      }
    });

    // MediaSession API: integrates with iOS Control Center, Android lock screen, CarPlay & TV remotes
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: titleRef.current || 'ايلين',
          artist: 'ايلين',
          artwork: posterRef.current
            ? [{src: posterRef.current, sizes: '512x512', type: 'image/jpeg'}]
            : [],
        });
        navigator.mediaSession.setActionHandler('play', () => art.play().catch(() => {}));
        navigator.mediaSession.setActionHandler('pause', () => art.pause());
        navigator.mediaSession.setActionHandler('seekbackward', (d) => {
          art.backward = d.seekOffset || 10;
        });
        navigator.mediaSession.setActionHandler('seekforward', (d) => {
          art.forward = d.seekOffset || 10;
        });
        navigator.mediaSession.setActionHandler(
          'nexttrack',
          hasNextRef.current && onNextEpisodeRef.current
            ? () => onNextEpisodeRef.current?.()
            : null,
        );
      } catch {
        // Ignore MediaSession errors on older browsers
      }
    }

    return () => {
      clearSettledTimers();
      resizeObserver?.disconnect();
      videoEl.removeEventListener('loadedmetadata', onVideoLayoutEvent);
      videoEl.removeEventListener('loadeddata', onVideoLayoutEvent);
      videoEl.removeEventListener('resize', onVideoLayoutEvent);
      window.removeEventListener('resize', onVideoLayoutEvent);
      window.removeEventListener('orientationchange', onVideoLayoutEvent);
      document.removeEventListener('fullscreenchange', onVideoLayoutEvent);
      document.removeEventListener('webkitfullscreenchange', onVideoLayoutEvent);
      setWatermarkTarget(null);
      setVideoFrameRect(null);
      if (activeHls) {
        activeHls.destroy();
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      art.destroy(true);
      artRef.current = null;
    };
  }, [activeStream, forceProxy, isLoading, showingIframe, isIosDevice]);

  // Smart TV Back / Escape exits embedded fullscreen cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' ||
        e.key === 'BrowserBack' ||
        e.key === 'GoBack' ||
        e.key === 'XF86Back'
      ) {
        if (isEmbedFullscreen) {
          e.preventDefault();
          setIsEmbedFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isEmbedFullscreen]);

  const watermarkNode = (
    <div
      className="pointer-events-none absolute z-20 overflow-visible"
      style={
        videoFrameRect && watermarkTarget && !showingIframe
          ? {
              top: `${videoFrameRect.top}px`,
              left: `${videoFrameRect.left}px`,
              width: `${videoFrameRect.width}px`,
              height: `${videoFrameRect.height}px`,
            }
          : {inset: 0}
      }
    >
      <PlayerWatermark
        visible={showWatermark}
        logoUrl={logoUrl}
        position={watermarkPosition}
        effectId={logoEffectId}
        speed={logoSpeed}
        size={logoSize}
        opacity={logoOpacity}
        frame={logoFrame}
        logoText={logoText}
        insideVideoFrame={Boolean(videoFrameRect && watermarkTarget && !showingIframe)}
        frameWidth={videoFrameRect?.width}
      />
    </div>
  );

  // Only show clean fullscreen toggle when falling back to embedded iframe (no servers/live broadcast badge inside player)
  const embedFullscreenControl = !isLoading && showingIframe && (
    <div
      className={`pointer-events-none absolute top-[max(0.65rem,env(safe-area-inset-top))] sm:top-[max(0.85rem,env(safe-area-inset-top))] z-[45] flex items-center ${
        watermarkPosition === 'top-left'
          ? 'right-[max(0.65rem,env(safe-area-inset-right))] sm:right-[max(0.85rem,env(safe-area-inset-right))]'
          : 'left-[max(0.65rem,env(safe-area-inset-left))] sm:left-[max(0.85rem,env(safe-area-inset-left))]'
      }`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setIsEmbedFullscreen((v) => !v);
        }}
        aria-label={isEmbedFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
        className="tv-focusable pointer-events-auto inline-flex items-center justify-center min-h-[36px] min-w-[36px] px-2.5 py-1.5 rounded-xl bg-black/72 hover:bg-black/90 backdrop-blur-md border border-white/15 text-xs font-bold text-white shadow-xl cursor-pointer"
      >
        {isEmbedFullscreen ? (
          <Minimize className="w-4 h-4 text-rose-400" />
        ) : (
          <Maximize className="w-4 h-4 text-amber-400" />
        )}
      </button>
    </div>
  );

  return (
    <div
      ref={outerRef}
      className={
        isEmbedFullscreen
          ? 'fixed inset-0 z-[120] w-screen h-[100dvh] bg-black overflow-hidden select-none'
          : 'relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-white/10 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)] select-none'
      }
    >
      {/* Artplayer v5.4.0 Mount (LTR so timeline, volume & controls always align cleanly) */}
      <div
        ref={artMountRef}
        dir="ltr"
        className={`w-full h-full ${showingIframe || isLoading || streamError ? 'hidden' : 'block'}`}
      />

      {/* Portal Watermark into Artplayer's REAL fullscreen/rotation container anchored to exact video picture bounds */}
      {watermarkTarget && !showingIframe
        ? createPortal(watermarkNode, watermarkTarget)
        : (
            <>
              {watermarkNode}
              {embedFullscreenControl}
            </>
          )}

      {/* Sandboxed Zero-Popup Embed Fallback */}
      {showingIframe && iframeSrc && (
        <iframe
          key={`${iframeSrc}-${refreshNonce}`}
          src={iframeSrc}
          title={title}
          className="relative z-0 w-full h-full border-0 bg-black"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media; screen-wake-lock"
          allowFullScreen
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-presentation"
        />
      )}

      {/* Unified Loading Overlay */}
      {isLoading && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#050304]/92 backdrop-blur-md">
          {poster && (
            <img
              src={poster}
              alt={title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-20"
            />
          )}
          <div className="relative z-10 flex flex-col items-center gap-3.5 text-center px-6">
            <div className="w-11 h-11 rounded-full border-2 border-rose-500/25 border-t-rose-500 animate-spin" />
            <p className="text-sm sm:text-base font-bold text-white">جاري تجهيز مشغل ايلين...</p>
          </div>
        </div>
      )}

      {/* Error Retry Overlay */}
      {streamError && !isLoading && !showingIframe && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#050304]/95 p-6 text-center">
          <p className="text-sm sm:text-base font-semibold text-white mb-3 max-w-md">
            {streamError}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                retriedUnifiedRef.current = false;
                setStreamError(null);
                setRefreshNonce((n) => n + 1);
                onRefreshServers?.();
              }}
              className="tv-focusable inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-l from-rose-600 to-amber-500 text-white font-bold text-xs sm:text-sm hover:brightness-110 transition-all cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تحديث البث</span>
            </button>
          </div>
        </div>
      )}

      {/* Automatic Next-Episode Countdown Overlay */}
      {autoNextCountdown !== null && hasNextEpisode && onNextEpisode && (
        <div className="absolute inset-0 z-[55] bg-black/78 backdrop-blur-md flex items-center justify-center p-4 animate-view-enter">
          <div className="w-full max-w-md rounded-2xl bg-[#10080A]/95 border border-white/15 p-5 sm:p-6 text-center space-y-4 shadow-2xl">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-medium text-amber-300 font-mono-nums">
                التشغيل التلقائي خلال {autoNextCountdown} ثوانٍ
              </p>
              <h3 className="text-base sm:text-lg font-bold text-white line-clamp-2">
                {nextEpisodeTitle || 'الحلقة التالية'}
              </h3>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setAutoNextCountdown(null);
                  onNextEpisode();
                }}
                className="tv-focusable inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-l from-rose-600 to-amber-500 text-white font-bold text-sm shadow-lg hover:brightness-110 active:scale-[0.97] cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span>تشغيل الآن</span>
              </button>
              <button
                type="button"
                onClick={() => setAutoNextCountdown(null)}
                className="tv-focusable inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-zinc-200 font-medium text-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>إلغاء</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
