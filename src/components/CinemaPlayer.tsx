import {useCallback, useEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import Artplayer from 'artplayer';
import Hls from 'hls.js';
import {
  FastForward,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  Rewind,
  SkipForward,
  Tv,
  Volume2,
  VolumeX,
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
import {
  buildMedia3Payload,
  getMedia3Bridge,
  launchNativeMedia3Player,
  type Media3ProgressEventDetail,
} from '../lib/media3Bridge.ts';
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
  const [isMuted, setIsMuted] = useState(false);
  const [hasNativeMedia3, setHasNativeMedia3] = useState(false);
  const [isEmbedFullscreen, setIsEmbedFullscreen] = useState(false);
  const [autoNextCountdown, setAutoNextCountdown] = useState<number | null>(null);
  const [isIosDevice] = useState(() => detectIosTouchDevice());

  // Detect native Jetpack Media3 1.11.2 JS Bridge & listen for live playback sync events
  useEffect(() => {
    setHasNativeMedia3(Boolean(getMedia3Bridge()));
    const onMedia3Progress = (e: Event) => {
      const detail = (e as CustomEvent<Media3ProgressEventDetail>).detail;
      if (!detail || typeof detail.currentTime !== 'number') return;
      if (detail.currentTime > 3) {
        resumePositionRef.current = detail.currentTime;
      }
      onProgressRef.current?.(detail.currentTime, detail.duration || 0);
    };
    const onMedia3Next = () => {
      if (hasNextRef.current && onNextEpisodeRef.current) {
        onNextEpisodeRef.current();
      }
    };
    window.addEventListener('eilin:media3-progress', onMedia3Progress);
    window.addEventListener('eilin:media3-next', onMedia3Next);
    return () => {
      window.removeEventListener('eilin:media3-progress', onMedia3Progress);
      window.removeEventListener('eilin:media3-next', onMedia3Next);
    };
  }, []);
  const [seekHud, setSeekHud] = useState<{
    direction: 'backward' | 'forward';
    seconds: number;
    seq: number;
  } | null>(null);
  const [statusHud, setStatusHud] = useState<{
    kind: 'play' | 'pause' | 'volume' | 'mute' | 'next';
    value?: number;
    label: string;
    seq: number;
  } | null>(null);
  const seekHudTimerRef = useRef<number | null>(null);
  const statusHudTimerRef = useRef<number | null>(null);
  const seekAccumRef = useRef<{direction: 'backward' | 'forward'; seconds: number; ts: number}>({
    direction: 'forward',
    seconds: 0,
    ts: 0,
  });
  const lastTouchTapRef = useRef<{
    time: number;
    x: number;
    y: number;
    side: 'left' | 'right' | 'center';
  } | null>(null);
  const touchStartRef = useRef<{x: number; y: number; time: number} | null>(null);

  const showSeekHud = useCallback((direction: 'backward' | 'forward', deltaSeconds = 10) => {
    const now = Date.now();
    const prev = seekAccumRef.current;
    const isSameBurst = prev.direction === direction && now - prev.ts < 900;
    const total = isSameBurst ? prev.seconds + deltaSeconds : deltaSeconds;
    seekAccumRef.current = {direction, seconds: total, ts: now};
    setSeekHud((cur) => ({direction, seconds: total, seq: (cur?.seq || 0) + 1}));
    if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
    seekHudTimerRef.current = window.setTimeout(() => {
      setSeekHud(null);
    }, 850);
  }, []);

  const showStatusHud = useCallback(
    (kind: 'play' | 'pause' | 'volume' | 'mute' | 'next', label: string, value?: number) => {
      setStatusHud((cur) => ({kind, label, value, seq: (cur?.seq || 0) + 1}));
      if (statusHudTimerRef.current) window.clearTimeout(statusHudTimerRef.current);
      statusHudTimerRef.current = window.setTimeout(() => {
        setStatusHud(null);
      }, 900);
    },
    [],
  );

  const performRelativeSeek = useCallback(
    (deltaSeconds: number) => {
      const art = artRef.current;
      if (!art) return;
      const video = art.video;
      const duration =
        Number.isFinite(art.duration) && art.duration > 0
          ? art.duration
          : Number.isFinite(video?.duration) && video.duration > 0
            ? video.duration
            : 0;
      const current = Number.isFinite(art.currentTime) ? art.currentTime : 0;
      const target =
        duration > 0
          ? Math.max(0, Math.min(duration - 0.5, current + deltaSeconds))
          : Math.max(0, current + deltaSeconds);
      try {
        art.seek = target;
      } catch {
        if (video) video.currentTime = target;
      }
      showSeekHud(deltaSeconds >= 0 ? 'forward' : 'backward', Math.abs(deltaSeconds));
    },
    [showSeekHud],
  );

  useEffect(() => {
    return () => {
      if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
      if (statusHudTimerRef.current) window.clearTimeout(statusHudTimerRef.current);
    };
  }, []);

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
      hotkey: false,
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

    art.on('video:volumechange', () => {
      setIsMuted(Boolean(art.muted || art.volume === 0));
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

  // Smart TV / Android TV remote control, Media Keys & Keyboard handler
  useEffect(() => {
    const isInteractiveElement = (el: EventTarget | null): boolean => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable) return true;
      if (el.closest('.art-setting-panel, .art-contextmenu, .art-bottom, .art-controls, button, a, [role="button"]')) {
        return true;
      }
      return false;
    };

    const isTextInputFocused = (): boolean => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    };

    const onKey = (e: KeyboardEvent) => {
      const key = e.key;
      const code = e.code;

      // Always allow Escape / TV Back to exit embedded or native fullscreen cleanly first
      if (
        key === 'Escape' ||
        key === 'BrowserBack' ||
        key === 'GoBack' ||
        key === 'XF86Back' ||
        key === 'Backspace'
      ) {
        if (isTextInputFocused()) return;
        if (isEmbedFullscreen) {
          e.preventDefault();
          e.stopPropagation();
          setIsEmbedFullscreen(false);
          return;
        }
        const art = artRef.current;
        if (art && (art.fullscreen || art.fullscreenWeb)) {
          e.preventDefault();
          e.stopPropagation();
          art.fullscreen = false;
          art.fullscreenWeb = false;
          return;
        }
        return;
      }

      if (showingIframe || isLoading || streamError) return;
      const art = artRef.current;
      if (!art) return;
      if (isTextInputFocused()) return;

      // Respond to arrow keys ONLY when player container itself has focus or fullscreen is active
      // (so page-level D-Pad navigation on Watch page stays completely smooth and never gets hijacked!)
      const activeEl = document.activeElement as HTMLElement | null;
      const isPlayerFocused = Boolean(
        outerRef.current?.contains(activeEl) || art.fullscreen || art.fullscreenWeb,
      );
      const isNeutralMediaKey =
        key === 'MediaPlay' ||
        key === 'MediaPause' ||
        key === 'MediaPlayPause' ||
        key === 'MediaFastForward' ||
        key === 'MediaRewind' ||
        key === 'MediaTrackNext' ||
        code === 'MediaPlay' ||
        code === 'MediaPause' ||
        code === 'MediaPlayPause' ||
        code === 'MediaFastForward' ||
        code === 'MediaRewind' ||
        code === 'MediaTrackNext';
      if (!isPlayerFocused && !isNeutralMediaKey) return;

      // Ignore modifiers like Ctrl+F / Alt+Arrow
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      // Seek forward +10s (D-Pad Right, MediaFastForward, L)
      if (
        key === 'ArrowRight' ||
        key === 'MediaFastForward' ||
        key === 'FastForward' ||
        code === 'MediaFastForward' ||
        key === 'l' ||
        key === 'L'
      ) {
        if (activeEl?.closest('.art-setting-panel')) return;
        e.preventDefault();
        e.stopPropagation();
        performRelativeSeek(10);
        return;
      }

      // Seek backward -10s (D-Pad Left, MediaRewind, J)
      if (
        key === 'ArrowLeft' ||
        key === 'MediaRewind' ||
        key === 'Rewind' ||
        code === 'MediaRewind' ||
        key === 'j' ||
        key === 'J'
      ) {
        if (activeEl?.closest('.art-setting-panel')) return;
        e.preventDefault();
        e.stopPropagation();
        performRelativeSeek(-10);
        return;
      }

      // Volume up +10% (D-Pad Up when inside player/fullscreen)
      if (key === 'ArrowUp') {
        if (activeEl?.closest('.art-setting-panel')) return;
        if (!outerRef.current?.contains(activeEl) && !art.fullscreen && !art.fullscreenWeb) return;
        e.preventDefault();
        e.stopPropagation();
        if (art.muted) art.muted = false;
        const nextVol = Math.min(1, Math.round((art.volume + 0.1) * 10) / 10);
        art.volume = nextVol;
        showStatusHud('volume', `${Math.round(nextVol * 100)}%`, nextVol);
        return;
      }

      // Volume down -10% (D-Pad Down when inside player/fullscreen)
      if (key === 'ArrowDown') {
        if (activeEl?.closest('.art-setting-panel')) return;
        if (!outerRef.current?.contains(activeEl) && !art.fullscreen && !art.fullscreenWeb) return;
        e.preventDefault();
        e.stopPropagation();
        const nextVol = Math.max(0, Math.round((art.volume - 0.1) * 10) / 10);
        art.volume = nextVol;
        showStatusHud(nextVol === 0 ? 'mute' : 'volume', `${Math.round(nextVol * 100)}%`, nextVol);
        return;
      }

      // Dedicated TV remote Play / Pause / PlayPause keys
      if (key === 'MediaPlay' || code === 'MediaPlay') {
        e.preventDefault();
        art.play().catch(() => {});
        showStatusHud('play', 'تشغيل');
        return;
      }
      if (key === 'MediaPause' || code === 'MediaPause') {
        e.preventDefault();
        art.pause();
        showStatusHud('pause', 'إيقاف مؤقت');
        return;
      }
      if (key === 'MediaPlayPause' || code === 'MediaPlayPause' || key === 'k' || key === 'K') {
        e.preventDefault();
        if (art.playing) {
          art.pause();
          showStatusHud('pause', 'إيقاف مؤقت');
        } else {
          art.play().catch(() => {});
          showStatusHud('play', 'تشغيل');
        }
        return;
      }

      // Space or OK/Enter toggles play/pause when not focused on a control bar button
      if (
        key === ' ' ||
        code === 'Space' ||
        key === 'Enter' ||
        key === 'Select' ||
        key === 'Accept'
      ) {
        if (isInteractiveElement(e.target) && e.target !== outerRef.current) return;
        if (key === 'Enter' && !outerRef.current?.contains(activeEl) && !art.fullscreen && !art.fullscreenWeb) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (art.playing) {
          art.pause();
          showStatusHud('pause', 'إيقاف مؤقت');
        } else {
          art.play().catch(() => {});
          showStatusHud('play', 'تشغيل');
        }
        return;
      }

      // Fullscreen shortcut (F)
      if (key === 'f' || key === 'F') {
        e.preventDefault();
        art.fullscreen = !art.fullscreen;
        return;
      }

      // Mute shortcut (M)
      if (key === 'm' || key === 'M') {
        e.preventDefault();
        art.muted = !art.muted;
        showStatusHud(art.muted ? 'mute' : 'volume', art.muted ? 'كتم الصوت' : `${Math.round(art.volume * 100)}%`, art.muted ? 0 : art.volume);
        return;
      }

      // Next episode shortcut (MediaTrackNext / N)
      if (
        (key === 'MediaTrackNext' || code === 'MediaTrackNext' || key === 'n' || key === 'N') &&
        hasNextRef.current &&
        onNextEpisodeRef.current
      ) {
        e.preventDefault();
        showStatusHud('next', 'الحلقة التالية');
        onNextEpisodeRef.current();
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [isEmbedFullscreen, showingIframe, isLoading, streamError, performRelativeSeek, showStatusHud]);

  // Double-tap (mobile/tablet) & double-click (desktop) left=-10s / right=+10s
  useEffect(() => {
    const art = artRef.current;
    const playerEl = art?.template?.$player;
    if (!art || !playerEl || showingIframe || isLoading || streamError) return;

    const shouldIgnoreTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return true;
      return Boolean(
        target.closest(
          '.art-bottom, .art-setting-panel, .art-contextmenu, .art-controls, .art-lock, .art-loading, button, a, input, select, [role="button"]',
        ),
      );
    };

    const resolveSide = (clientX: number): 'left' | 'right' | 'center' => {
      const rect = playerEl.getBoundingClientRect();
      if (rect.width <= 0) return 'center';
      const rel = (clientX - rect.left) / rect.width;
      if (rel < 0.44) return 'left';
      if (rel > 0.56) return 'right';
      return 'center';
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (shouldIgnoreTarget(e.target)) return;
      const side = resolveSide(e.clientX);
      if (side === 'center') return;
      e.preventDefault();
      e.stopPropagation();
      performRelativeSeek(side === 'left' ? -10 : 10);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || shouldIgnoreTarget(e.target)) {
        touchStartRef.current = null;
        return;
      }
      const t = e.touches[0];
      touchStartRef.current = {x: t.clientX, y: t.clientY, time: Date.now()};
    };

    const onTouchEnd = (e: TouchEvent) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || e.changedTouches.length !== 1 || shouldIgnoreTarget(e.target)) return;
      const t = e.changedTouches[0];
      // Ignore swipes / long presses
      if (
        Math.abs(t.clientX - start.x) > 18 ||
        Math.abs(t.clientY - start.y) > 18 ||
        Date.now() - start.time > 280
      ) {
        return;
      }

      const side = resolveSide(t.clientX);
      if (side === 'center') {
        lastTouchTapRef.current = null;
        return;
      }

      const now = Date.now();
      const prev = lastTouchTapRef.current;
      if (
        prev &&
        prev.side === side &&
        now - prev.time < 320 &&
        Math.abs(t.clientX - prev.x) < 65 &&
        Math.abs(t.clientY - prev.y) < 65
      ) {
        e.preventDefault();
        e.stopPropagation();
        performRelativeSeek(side === 'left' ? -10 : 10);
        // Keep last tap alive slightly so rapid 3rd/4th taps continue accumulating cleanly
        lastTouchTapRef.current = {time: now, x: t.clientX, y: t.clientY, side};
      } else {
        lastTouchTapRef.current = {time: now, x: t.clientX, y: t.clientY, side};
      }
    };

    playerEl.addEventListener('dblclick', onDoubleClick, true);
    playerEl.addEventListener('touchstart', onTouchStart, {passive: true});
    playerEl.addEventListener('touchend', onTouchEnd, {passive: false});
    return () => {
      playerEl.removeEventListener('dblclick', onDoubleClick, true);
      playerEl.removeEventListener('touchstart', onTouchStart);
      playerEl.removeEventListener('touchend', onTouchEnd);
    };
  }, [activeStream, forceProxy, showingIframe, isLoading, streamError, performRelativeSeek]);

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

      {/* Double-Tap / Remote Seek Ripple HUD (portaled cleanly inside fullscreen/rotation bounds) */}
      {seekHud && (
        <div
          key={seekHud.seq}
          dir="ltr"
          className={`pointer-events-none absolute top-0 bottom-0 w-[40%] max-w-[340px] flex items-center justify-center z-40 animate-view-enter ${
            seekHud.direction === 'backward'
              ? 'left-0 rounded-r-full bg-gradient-to-r from-red-600/32 via-black/22 to-transparent'
              : 'right-0 rounded-l-full bg-gradient-to-l from-red-600/32 via-black/22 to-transparent'
          }`}
        >
          <div className="flex flex-col items-center gap-1.5 px-4 py-3 rounded-2xl bg-black/72 backdrop-blur-md border border-red-500/35 text-white shadow-[0_12px_36px_rgba(229,9,20,0.4)]">
            {seekHud.direction === 'backward' ? (
              <Rewind className="w-7 h-7 sm:w-8 sm:h-8 text-[#FF2A38] fill-[#FF2A38]/30" />
            ) : (
              <FastForward className="w-7 h-7 sm:w-8 sm:h-8 text-[#FF2A38] fill-[#FF2A38]/30" />
            )}
            <span className="text-xs sm:text-sm font-extrabold font-mono-nums tracking-wide">
              {seekHud.direction === 'backward' ? `-${seekHud.seconds}s` : `+${seekHud.seconds}s`}
            </span>
          </div>
        </div>
      )}

      {/* Remote Control Volume / Play / Pause Status HUD */}
      {statusHud && (
        <div
          key={statusHud.seq}
          className="pointer-events-none absolute inset-0 flex items-center justify-center z-40"
        >
          <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-black/78 backdrop-blur-md border border-white/15 text-white shadow-2xl animate-view-enter">
            {statusHud.kind === 'play' && <Play className="w-5 h-5 text-[#FF2A38] fill-[#FF2A38]" />}
            {statusHud.kind === 'pause' && <Pause className="w-5 h-5 text-[#FF2A38] fill-[#FF2A38]" />}
            {statusHud.kind === 'mute' && <VolumeX className="w-5 h-5 text-zinc-300" />}
            {statusHud.kind === 'volume' && <Volume2 className="w-5 h-5 text-[#FF2A38]" />}
            {statusHud.kind === 'next' && <SkipForward className="w-5 h-5 text-[#FF2A38]" />}
            <span className="text-xs sm:text-sm font-bold font-mono-nums">{statusHud.label}</span>
            {typeof statusHud.value === 'number' && (statusHud.kind === 'volume' || statusHud.kind === 'mute') && (
              <div className="w-20 h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-l from-[#FF2A38] to-[#9E000A] transition-all duration-150"
                  style={{width: `${Math.round(statusHud.value * 100)}%`}}
                />
              </div>
            )}
          </div>
        </div>
      )}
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
          <Maximize className="w-4 h-4 text-rose-300" />
        )}
      </button>
    </div>
  );

  const handleTogglePlayPause = () => {
    const art = artRef.current;
    if (!art) return;
    if (art.playing) {
      art.pause();
      showStatusHud('pause', 'إيقاف مؤقت');
    } else {
      art.play().catch(() => {});
      showStatusHud('play', 'تشغيل');
    }
  };

  const handleToggleMute = () => {
    const art = artRef.current;
    if (!art) return;
    art.muted = !art.muted;
    setIsMuted(art.muted);
    showStatusHud(
      art.muted ? 'mute' : 'volume',
      art.muted ? 'كتم الصوت' : `${Math.round(art.volume * 100)}%`,
      art.muted ? 0 : art.volume,
    );
  };

  const handleToggleFullscreen = () => {
    if (showingIframe) {
      setIsEmbedFullscreen((v) => !v);
      return;
    }
    const art = artRef.current;
    if (!art) return;
    art.fullscreen = !art.fullscreen;
  };

  const encodeEpisodeIdSafe = (raw: string): string => {
    try {
      const bytes = new TextEncoder().encode(raw);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    } catch {
      return raw;
    }
  };

  const handleOpenNativeMedia3 = () => {
    if (streams.length === 0) return;
    const payload = buildMedia3Payload({
      id: encodeEpisodeIdSafe(episodeUrl),
      title,
      poster,
      resumeSeconds: resumePositionRef.current || 0,
      autoPlayNext,
      hasNextEpisode,
      nextEpisodeTitle,
      logoUrl,
      watermarkPosition,
      streams,
    });
    artRef.current?.pause();
    launchNativeMedia3Player(payload);
  };

  return (
    <div className="w-full space-y-2.5">
      <div
        ref={outerRef}
        tabIndex={0}
        data-player-container="true"
        aria-label={`مشغل الفيديو: ${title}`}
        className={
          isEmbedFullscreen
            ? 'fixed inset-0 z-[120] w-screen h-[100dvh] bg-black overflow-hidden select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500/80'
            : 'relative w-full aspect-video max-h-[74dvh] sm:max-h-[76dvh] lg:max-h-[78dvh] xl:max-h-[82dvh] mx-auto rounded-xl sm:rounded-2xl lg:rounded-3xl overflow-hidden bg-black border border-white/10 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)] select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500/80'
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
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full border-2 border-rose-500/25 border-t-rose-500 animate-spin" />
            <p className="text-sm sm:text-base lg:text-lg font-bold text-white">جاري تجهيز مشغل ايلين...</p>
          </div>
        </div>
      )}

      {/* Error Retry Overlay */}
      {streamError && !isLoading && !showingIframe && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#050304]/95 p-6 text-center">
          <p className="text-sm sm:text-base lg:text-lg font-semibold text-white mb-4 max-w-md">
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
              className="tv-focusable inline-flex items-center gap-2 min-h-[44px] sm:min-h-[46px] px-5 sm:px-6 py-2.5 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white font-bold text-xs sm:text-sm hover:brightness-110 transition-all cursor-pointer shadow-lg touch-manipulation"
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
          <div className="w-full max-w-md rounded-2xl bg-[#100608]/95 border border-red-500/25 p-5 sm:p-6 text-center space-y-4 shadow-2xl">
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-medium text-rose-300 font-mono-nums">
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
                className="tv-focusable inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] text-white font-bold text-sm shadow-lg hover:brightness-110 active:scale-[0.97] cursor-pointer touch-manipulation"
              >
                <SkipForward className="w-4 h-4" />
                <span>تشغيل الآن</span>
              </button>
              <button
                type="button"
                onClick={() => setAutoNextCountdown(null)}
                className="tv-focusable inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-zinc-200 font-medium text-sm cursor-pointer touch-manipulation"
              >
                <X className="w-4 h-4" />
                <span>إلغاء</span>
              </button>
            </div>
          </div>
        </div>
      )}
      </div>

      {/* Android TV, Tablet & Remote Control Focusable Quick Bar (works with D-Pad & Touch on EVERY device) */}
      {!isLoading && !streamError && !isEmbedFullscreen && (
        <div
          data-tv-row="true"
          className="flex flex-wrap items-center justify-center sm:justify-between gap-2 sm:gap-2.5 px-2.5 sm:px-3.5 lg:px-4 py-2 sm:py-2.5 rounded-xl sm:rounded-2xl bg-[#100608]/95 border border-white/[0.08] shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            {!showingIframe && (
              <>
                <button
                  type="button"
                  onClick={() => performRelativeSeek(10)}
                  aria-label="تقديم 10 ثوانٍ"
                  className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[44px] lg:min-h-[46px] px-3 sm:px-3.5 lg:px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer transition-colors touch-manipulation"
                >
                  <FastForward className="w-4 h-4 text-rose-400" />
                  <span>+10ث</span>
                </button>
                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                  className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[44px] lg:min-h-[46px] px-4 sm:px-5 lg:px-6 py-2 rounded-xl bg-gradient-to-l from-[#FF1E2D] via-[#E50914] to-[#9E000A] border border-red-400/40 text-xs sm:text-sm font-bold text-white cursor-pointer shadow touch-manipulation"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-4 h-4 fill-current" />
                      <span>إيقاف</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-current" />
                      <span>تشغيل</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => performRelativeSeek(-10)}
                  aria-label="رجوع 10 ثوانٍ"
                  className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[44px] lg:min-h-[46px] px-3 sm:px-3.5 lg:px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer transition-colors touch-manipulation"
                >
                  <Rewind className="w-4 h-4 text-rose-400" />
                  <span>-10ث</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={isMuted ? 'إلغاء كتم الصوت' : 'كتم الصوت'}
                  className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[44px] lg:min-h-[46px] px-3 sm:px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer transition-colors touch-manipulation"
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-zinc-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-rose-400" />
                  )}
                  <span className="hidden sm:inline">{isMuted ? 'مكتوم' : 'الصوت'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label="ملء الشاشة"
              className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[44px] lg:min-h-[46px] px-3 sm:px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer transition-colors touch-manipulation"
            >
              <Maximize className="w-4 h-4 text-rose-300" />
              <span>ملء الشاشة</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            {hasNativeMedia3 && streams.some((s) => s.mode === 'hls' || s.mode === 'mp4') && (
              <button
                type="button"
                onClick={handleOpenNativeMedia3}
                className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[44px] lg:min-h-[46px] px-3.5 sm:px-4 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/35 border border-red-500/45 text-xs sm:text-sm font-bold text-rose-200 cursor-pointer transition-colors touch-manipulation"
              >
                <Tv className="w-4 h-4" />
                <span>تشغيل بـ Media3 TV</span>
              </button>
            )}
            {hasNextEpisode && onNextEpisode && (
              <button
                type="button"
                onClick={onNextEpisode}
                className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] sm:min-h-[44px] lg:min-h-[46px] px-3.5 sm:px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 border border-white/10 text-xs sm:text-sm font-bold text-white cursor-pointer transition-colors touch-manipulation"
              >
                <SkipForward className="w-4 h-4 text-rose-400" />
                <span>الحلقة التالية</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
