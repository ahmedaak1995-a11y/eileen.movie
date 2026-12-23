import {useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent} from 'react';
import Hls from 'hls.js';
import {
  FastForward,
  Lock,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Rewind,
  Settings,
  SkipForward,
  SlidersHorizontal,
  Tv,
  Unlock,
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

interface QualityOption {
  level: number;
  height: number;
  label: string;
}

type AspectMode = 'contain' | 'cover' | 'fill';
type OpenMenuKind = 'none' | 'quality' | 'speed';

const PLAYBACK_SPEEDS = [0.75, 1, 1.25, 1.5, 2] as const;
const ASPECT_LABELS: Record<AspectMode, string> = {
  contain: 'مناسب',
  cover: 'ملء',
  fill: 'تمدد',
};

function computeVideoFrameRect(
  container: HTMLElement | null,
  video: HTMLVideoElement | null,
  aspectMode: AspectMode,
): VideoFrameRect | null {
  if (!container) return null;
  const cr = container.getBoundingClientRect();
  if (cr.width <= 0 || cr.height <= 0) return null;

  if (!video || aspectMode === 'fill' || aspectMode === 'cover') {
    return {top: 0, left: 0, width: cr.width, height: cr.height};
  }

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (vw <= 0 || vh <= 0) {
    return {top: 0, left: 0, width: cr.width, height: cr.height};
  }

  const boxRatio = cr.width / cr.height;
  const videoRatio = vw / vh;
  let renderW = cr.width;
  let renderH = cr.height;
  let offsetX = 0;
  let offsetY = 0;

  if (videoRatio > boxRatio) {
    renderW = cr.width;
    renderH = cr.width / videoRatio;
    offsetY = (cr.height - renderH) / 2;
  } else {
    renderH = cr.height;
    renderW = cr.height * videoRatio;
    offsetX = (cr.width - renderW) / 2;
  }

  return {
    top: Math.max(0, offsetY),
    left: Math.max(0, offsetX),
    width: Math.max(1, renderW),
    height: Math.max(1, renderH),
  };
}

function formatQualityLabel(height?: number, idx = 0): string {
  if (!height) return `جودة ${idx + 1}`;
  if (height >= 2160) return '4K';
  if (height >= 1440) return '2K';
  if (height >= 1080) return '1080p';
  if (height >= 720) return '720p';
  if (height >= 480) return '480p';
  return `${height}p`;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${mm}:${ss}`;
  return `${mm}:${ss}`;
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
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const playBtnRef = useRef<HTMLButtonElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  const restoredSeekRef = useRef(false);
  const resumePositionRef = useRef(initialTime);
  const lastSavedTickRef = useRef(-1);
  const retriedUnifiedRef = useRef(false);
  const hlsRecoveryCountRef = useRef({network: 0, media: 0});
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const controlsTimerRef = useRef<number | null>(null);
  const seekHudTimerRef = useRef<number | null>(null);
  const statusHudTimerRef = useRef<number | null>(null);
  const seekAccumRef = useRef<{direction: 'backward' | 'forward'; seconds: number; ts: number}>({
    direction: 'forward',
    seconds: 0,
    ts: 0,
  });
  const lastTapRef = useRef<{time: number; x: number; side: 'left' | 'right' | 'center'} | null>(
    null,
  );
  const touchStartRef = useRef<{x: number; y: number; time: number} | null>(null);
  const scrubbingRef = useRef(false);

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

  // Stream & player state
  const [streams, setStreams] = useState<ResolvedStream[]>([]);
  const [streamIdx, setStreamIdx] = useState(0);
  const [loadingStream, setLoadingStream] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [forceProxy, setForceProxy] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedEnd, setBufferedEnd] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [aspectMode, setAspectMode] = useState<AspectMode>('contain');
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [activeQualityLevel, setActiveQualityLevel] = useState(-1);

  const [controlsVisible, setControlsVisible] = useState(true);
  const [openMenu, setOpenMenu] = useState<OpenMenuKind>('none');
  const [touchLocked, setTouchLocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isCssFullscreen, setIsCssFullscreen] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [hoverTime, setHoverTime] = useState<{ratio: number; seconds: number} | null>(null);
  const [hasNativeMedia3, setHasNativeMedia3] = useState(false);
  const [autoNextCountdown, setAutoNextCountdown] = useState<number | null>(null);
  const [videoFrameRect, setVideoFrameRect] = useState<VideoFrameRect | null>(null);
  const [isIosDevice] = useState(() => detectIosTouchDevice());

  const [seekHud, setSeekHud] = useState<{
    direction: 'backward' | 'forward';
    seconds: number;
    seq: number;
  } | null>(null);
  const [statusHud, setStatusHud] = useState<{
    kind: 'play' | 'pause' | 'volume' | 'mute' | 'speed' | 'aspect' | 'next';
    value?: number;
    label: string;
    seq: number;
  } | null>(null);

  const activeStream = streams[streamIdx] || null;
  const isLoading = loadingStream || externalLoading;
  const showingIframe = Boolean(
    activeStream && !isLoading && !streamError && activeStream.mode === 'iframe',
  );
  const iframeSrc = activeStream?.embedUrl || activeStream?.url || '';
  const effectiveFullscreen = isFullscreen || isCssFullscreen;

  // Detect PiP support & native Jetpack Media3 1.11.2 TV Bridge
  useEffect(() => {
    setPipSupported(
      typeof document !== 'undefined' &&
        Boolean((document as Document & {pictureInPictureEnabled?: boolean}).pictureInPictureEnabled),
    );
    setHasNativeMedia3(Boolean(getMedia3Bridge()));
    const onMedia3Progress = (e: Event) => {
      const detail = (e as CustomEvent<Media3ProgressEventDetail>).detail;
      if (!detail || typeof detail.currentTime !== 'number') return;
      if (detail.currentTime > 3) resumePositionRef.current = detail.currentTime;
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

  // Controls auto-hide scheduler
  const scheduleHideControls = useCallback(
    (delayMs = 3600) => {
      if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
      if (!isPlaying || openMenu !== 'none' || touchLocked) return;
      controlsTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false);
        setOpenMenu('none');
      }, delayMs);
    },
    [isPlaying, openMenu, touchLocked],
  );

  const revealControls = useCallback(
    (autoHideMs = 3800) => {
      setControlsVisible(true);
      if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
      if (isPlaying && openMenu === 'none' && !touchLocked) {
        controlsTimerRef.current = window.setTimeout(() => {
          setControlsVisible(false);
        }, autoHideMs);
      }
    },
    [isPlaying, openMenu, touchLocked],
  );

  useEffect(() => {
    if (!isPlaying || openMenu !== 'none') {
      setControlsVisible(true);
      if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
    } else {
      scheduleHideControls(3400);
    }
  }, [isPlaying, openMenu, scheduleHideControls]);

  useEffect(() => {
    return () => {
      if (controlsTimerRef.current) window.clearTimeout(controlsTimerRef.current);
      if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
      if (statusHudTimerRef.current) window.clearTimeout(statusHudTimerRef.current);
    };
  }, []);

  const showSeekHud = useCallback((direction: 'backward' | 'forward', deltaSeconds = 10) => {
    const now = Date.now();
    const prev = seekAccumRef.current;
    const isSameBurst = prev.direction === direction && now - prev.ts < 950;
    const total = isSameBurst ? prev.seconds + deltaSeconds : deltaSeconds;
    seekAccumRef.current = {direction, seconds: total, ts: now};
    setSeekHud((cur) => ({direction, seconds: total, seq: (cur?.seq || 0) + 1}));
    if (seekHudTimerRef.current) window.clearTimeout(seekHudTimerRef.current);
    seekHudTimerRef.current = window.setTimeout(() => setSeekHud(null), 850);
  }, []);

  const showStatusHud = useCallback(
    (
      kind: 'play' | 'pause' | 'volume' | 'mute' | 'speed' | 'aspect' | 'next',
      label: string,
      value?: number,
    ) => {
      setStatusHud((cur) => ({kind, label, value, seq: (cur?.seq || 0) + 1}));
      if (statusHudTimerRef.current) window.clearTimeout(statusHudTimerRef.current);
      statusHudTimerRef.current = window.setTimeout(() => setStatusHud(null), 900);
    },
    [],
  );

  const performRelativeSeek = useCallback(
    (deltaSeconds: number) => {
      const video = videoRef.current;
      if (!video) return;
      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : duration;
      const cur = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      const target =
        dur > 0
          ? Math.max(0, Math.min(dur - 0.5, cur + deltaSeconds))
          : Math.max(0, cur + deltaSeconds);
      try {
        video.currentTime = target;
        setCurrentTime(target);
      } catch {
        // Ignore seek before ready
      }
      showSeekHud(deltaSeconds >= 0 ? 'forward' : 'backward', Math.abs(deltaSeconds));
    },
    [duration, showSeekHud],
  );

  const handleTogglePlayPause = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused || video.ended) {
      video.play().catch(() => {});
      showStatusHud('play', 'تشغيل');
    } else {
      video.pause();
      showStatusHud('pause', 'إيقاف مؤقت');
    }
    revealControls();
  }, [revealControls, showStatusHud]);

  const handleToggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
    showStatusHud(
      video.muted ? 'mute' : 'volume',
      video.muted ? 'كتم الصوت' : `${Math.round(video.volume * 100)}%`,
      video.muted ? 0 : video.volume,
    );
    revealControls();
  }, [revealControls, showStatusHud]);

  const adjustVolumeBy = useCallback(
    (delta: number) => {
      const video = videoRef.current;
      if (!video) return;
      const next = Math.max(0, Math.min(1, Number((video.volume + delta).toFixed(2))));
      video.volume = next;
      video.muted = next === 0;
      setVolume(next);
      setIsMuted(next === 0);
      showStatusHud(next === 0 ? 'mute' : 'volume', `${Math.round(next * 100)}%`, next);
    },
    [showStatusHud],
  );

  const handleCycleAspect = useCallback(() => {
    setAspectMode((prev) => {
      const order: AspectMode[] = ['contain', 'cover', 'fill'];
      const next = order[(order.indexOf(prev) + 1) % order.length];
      showStatusHud('aspect', `الأبعاد: ${ASPECT_LABELS[next]}`);
      return next;
    });
    revealControls();
  }, [revealControls, showStatusHud]);

  const handleSelectSpeed = useCallback(
    (rate: number) => {
      const video = videoRef.current;
      if (video) video.playbackRate = rate;
      setPlaybackRate(rate);
      setOpenMenu('none');
      showStatusHud('speed', `السرعة ${rate}x`);
      revealControls();
    },
    [revealControls, showStatusHud],
  );

  const handleSelectQuality = useCallback(
    (level: number, label: string) => {
      if (hlsRef.current) {
        hlsRef.current.currentLevel = level;
      }
      setActiveQualityLevel(level);
      setOpenMenu('none');
      showStatusHud('aspect', `الدقة: ${label}`);
      revealControls();
    },
    [revealControls, showStatusHud],
  );

  const handleTogglePip = useCallback(async () => {
    const video = videoRef.current as (HTMLVideoElement & {
      requestPictureInPicture?: () => Promise<unknown>;
    }) | null;
    if (!video || !video.requestPictureInPicture) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Unsupported in current context
    }
  }, []);

  const handleToggleFullscreen = useCallback(async () => {
    const container = outerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;

    if (showingIframe) {
      setIsCssFullscreen((v) => !v);
      return;
    }

    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        setIsCssFullscreen(false);
      }
      return;
    }

    if (isCssFullscreen) {
      setIsCssFullscreen(false);
      return;
    }

    try {
      if (container?.requestFullscreen) {
        await container.requestFullscreen();
        if (!detectEmbeddedContext() && typeof screen !== 'undefined' && 'orientation' in screen) {
          const ori = screen.orientation as ScreenOrientation & {
            lock?: (o: string) => Promise<void>;
          };
          ori.lock?.('landscape').catch(() => {});
        }
        return;
      }
      if (container?.webkitRequestFullscreen) {
        await container.webkitRequestFullscreen();
        return;
      }
    } catch {
      // Fallback to CSS fullscreen cleanly inside sandboxed WebViews/iframes
    }
    setIsCssFullscreen(true);
  }, [showingIframe, isCssFullscreen]);

  // Listen to native fullscreen changes & unlock orientation safely
  useEffect(() => {
    const onFsChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && !detectEmbeddedContext() && typeof screen !== 'undefined' && 'orientation' in screen) {
        try {
          screen.orientation.unlock?.();
        } catch {
          // Ignore unlock errors
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Lock watermark strictly to rendered video picture bounds
  useEffect(() => {
    const updateRect = () => {
      if (showingIframe) {
        setVideoFrameRect(null);
        return;
      }
      setVideoFrameRect(computeVideoFrameRect(outerRef.current, videoRef.current, aspectMode));
    };
    updateRect();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(updateRect) : null;
    if (ro && outerRef.current) ro.observe(outerRef.current);
    const v = videoRef.current;
    v?.addEventListener('loadedmetadata', updateRect);
    window.addEventListener('resize', updateRect);
    window.addEventListener('orientationchange', updateRect);
    return () => {
      ro?.disconnect();
      v?.removeEventListener('loadedmetadata', updateRect);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('orientationchange', updateRect);
    };
  }, [showingIframe, aspectMode, effectiveFullscreen, activeStream]);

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
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setBufferedEnd(0);
    setQualities([]);
    setActiveQualityLevel(-1);
    setOpenMenu('none');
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
        // Unsupported or battery saver
      }
    };
    void acquire();
    return () => {
      cancelled = true;
      releaseLock();
    };
  }, [isPlaying]);

  // Background stream freshness refresh every 4 minutes
  useEffect(() => {
    if (!onRefreshServers) return;
    const timer = window.setInterval(() => onRefreshServers(), 4 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [onRefreshServers]);

  // Resolve unified ad-free stream queue silently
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
      if (prev + 1 < streams.length) return prev + 1;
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

  // Automatic next-episode countdown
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

  // Attach HLS.js / Apple native HLS / direct MP4 stream cleanly to <video>
  useEffect(() => {
    const video = videoRef.current;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (
      !video ||
      !activeStream ||
      isLoading ||
      showingIframe ||
      activeStream.mode === 'iframe' ||
      activeStream.mode === 'unavailable'
    ) {
      return;
    }

    const useProxyNow = Boolean(activeStream.preferProxy || forceProxy);
    const streamUrl =
      activeStream.mode === 'hls' && useProxyNow && activeStream.proxyUrl
        ? activeStream.proxyUrl
        : activeStream.url;
    const resumeAt = resumePositionRef.current;

    setQualities([]);
    setActiveQualityLevel(-1);
    setIsBuffering(true);
    hlsRecoveryCountRef.current = {network: 0, media: 0};

    const seekAndPlay = () => {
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
      video.playbackRate = playbackRate;
      video.play().catch(() => {});
    };

    if (activeStream.mode === 'hls') {
      const preferNativeApple =
        isIosDevice && Boolean(video.canPlayType('application/vnd.apple.mpegurl'));

      if (!preferNativeApple && Hls.isSupported()) {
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
          maxBufferLength: 26,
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
        hlsRef.current = hls;
        hls.loadSource(streamUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          if (data.levels.length > 1) {
            const opts: QualityOption[] = [
              {level: -1, height: 99999, label: 'تلقائي'},
              ...data.levels
                .map((lvl, idx) => ({
                  level: idx,
                  height: lvl.height || 0,
                  label: formatQualityLabel(lvl.height, idx),
                }))
                .sort((a, b) => b.height - a.height),
            ];
            setQualities(opts);
          }
          restoredSeekRef.current = true;
          video.playbackRate = playbackRate;
          video.play().catch(() => {});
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

        return () => {
          hls.destroy();
          if (hlsRef.current === hls) hlsRef.current = null;
        };
      }

      // Native Apple AVFoundation HLS
      video.src = activeStream.proxyUrl || streamUrl;
      video.addEventListener('loadedmetadata', seekAndPlay, {once: true});
      const onError = () => {
        if (!useProxyNow && activeStream.proxyUrl) {
          setForceProxy(true);
        } else {
          advanceFailoverRef.current();
        }
      };
      video.addEventListener('error', onError, {once: true});
      return () => {
        video.removeEventListener('loadedmetadata', seekAndPlay);
        video.removeEventListener('error', onError);
      };
    }

    // Direct MP4 playback
    video.src = streamUrl;
    video.addEventListener('loadedmetadata', seekAndPlay, {once: true});
    const onError = () => {
      if (!useProxyNow && activeStream.proxyUrl && activeStream.proxyUrl !== streamUrl) {
        setForceProxy(true);
      } else {
        advanceFailoverRef.current();
      }
    };
    video.addEventListener('error', onError, {once: true});
    return () => {
      video.removeEventListener('loadedmetadata', seekAndPlay);
      video.removeEventListener('error', onError);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeStream, forceProxy, isLoading, showingIframe, isIosDevice]);

  // Android TV / Google TV / Keyboard Full Remote Control Handler
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      const key = e.key;
      const code = e.keyCode || 0;
      const insidePlayer = Boolean(outerRef.current?.contains(target)) || effectiveFullscreen;
      const isMediaKey =
        key === 'MediaPlayPause' ||
        key === 'MediaPlay' ||
        key === 'MediaPause' ||
        key === 'MediaFastForward' ||
        key === 'MediaRewind' ||
        key === 'MediaTrackNext' ||
        key === 'MediaTrackPrevious' ||
        code === 85 ||
        code === 179 ||
        code === 89 ||
        code === 90 ||
        code === 87 ||
        code === 88 ||
        code === 227 ||
        code === 228;

      if (!insidePlayer && !isMediaKey) return;

      // Back / Escape hierarchy: close menu -> hide HUD -> exit fullscreen
      if (key === 'Escape' || key === 'GoBack' || key === 'BrowserBack' || code === 4) {
        if (openMenu !== 'none') {
          e.preventDefault();
          e.stopPropagation();
          setOpenMenu('none');
          return;
        }
        if (effectiveFullscreen) {
          e.preventDefault();
          e.stopPropagation();
          void handleToggleFullscreen();
          return;
        }
        return;
      }

      if (showingIframe) return;

      // Global Media Remote Keys
      if (key === 'MediaPlayPause' || code === 85 || code === 179) {
        e.preventDefault();
        handleTogglePlayPause();
        return;
      }
      if (key === 'MediaPlay') {
        e.preventDefault();
        videoRef.current?.play().catch(() => {});
        showStatusHud('play', 'تشغيل');
        return;
      }
      if (key === 'MediaPause') {
        e.preventDefault();
        videoRef.current?.pause();
        showStatusHud('pause', 'إيقاف مؤقت');
        return;
      }
      if (key === 'MediaFastForward' || code === 90 || code === 228) {
        e.preventDefault();
        performRelativeSeek(10);
        return;
      }
      if (key === 'MediaRewind' || code === 89 || code === 227) {
        e.preventDefault();
        performRelativeSeek(-10);
        return;
      }
      if ((key === 'MediaTrackNext' || code === 87) && hasNextRef.current && onNextEpisodeRef.current) {
        e.preventDefault();
        showStatusHud('next', 'الحلقة التالية');
        onNextEpisodeRef.current();
        return;
      }

      // Direct keyboard / remote shortcuts when player container itself is focused or in fullscreen
      const containerFocused = target === outerRef.current || target === progressBarRef.current;

      if (key === ' ' && (containerFocused || effectiveFullscreen)) {
        e.preventDefault();
        handleTogglePlayPause();
        return;
      }

      if (key === 'f' || key === 'F') {
        e.preventDefault();
        void handleToggleFullscreen();
        return;
      }

      if (key === 'm' || key === 'M') {
        e.preventDefault();
        handleToggleMute();
        return;
      }

      // Scrubber slider or container seeking via D-Pad Left / Right
      if (
        (containerFocused || (effectiveFullscreen && !controlsVisible)) &&
        (key === 'ArrowRight' || key === 'ArrowLeft' || code === 22 || code === 21)
      ) {
        e.preventDefault();
        e.stopPropagation();
        performRelativeSeek(key === 'ArrowRight' || code === 22 ? 10 : -10);
        return;
      }

      if (
        (target === outerRef.current || (effectiveFullscreen && !controlsVisible)) &&
        (key === 'Enter' || key === 'Select' || code === 23)
      ) {
        e.preventDefault();
        e.stopPropagation();
        handleTogglePlayPause();
        return;
      }

      if (
        effectiveFullscreen &&
        !controlsVisible &&
        (key === 'ArrowDown' || code === 20)
      ) {
        e.preventDefault();
        e.stopPropagation();
        revealControls(4500);
        window.setTimeout(() => playBtnRef.current?.focus({preventScroll: true}), 30);
        return;
      }

      if (
        (target === outerRef.current || (effectiveFullscreen && !controlsVisible)) &&
        (key === 'ArrowUp' || code === 19)
      ) {
        e.preventDefault();
        e.stopPropagation();
        adjustVolumeBy(0.1);
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    effectiveFullscreen,
    controlsVisible,
    openMenu,
    showingIframe,
    handleTogglePlayPause,
    handleToggleFullscreen,
    handleToggleMute,
    performRelativeSeek,
    revealControls,
    adjustVolumeBy,
    showStatusHud,
  ]);

  // Double-tap / double-click seek zones (Mobile, Tablet, Desktop)
  const resolveSide = (clientX: number): 'left' | 'right' | 'center' => {
    const rect = outerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 'center';
    const rel = (clientX - rect.left) / rect.width;
    if (rel < 0.36) return 'left';
    if (rel > 0.64) return 'right';
    return 'center';
  };

  const handleStageClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (showingIframe || isLoading || streamError || touchLocked) return;
    if ((e.target as HTMLElement).closest('button, [data-player-ui="true"]')) return;
    const now = Date.now();
    const side = resolveSide(e.clientX);
    const prev = lastTapRef.current;
    if (side !== 'center' && prev && prev.side === side && now - prev.time < 300) {
      performRelativeSeek(side === 'left' ? -10 : 10);
      lastTapRef.current = {time: now, x: e.clientX, side};
      return;
    }
    lastTapRef.current = {time: now, x: e.clientX, side};
    if (controlsVisible) {
      if (isPlaying && openMenu === 'none') {
        setControlsVisible(false);
      } else {
        handleTogglePlayPause();
      }
    } else {
      revealControls();
    }
  };

  const handleStageDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (showingIframe || isLoading || streamError || touchLocked) return;
    if ((e.target as HTMLElement).closest('button, [data-player-ui="true"]')) return;
    const side = resolveSide(e.clientX);
    if (side === 'center') {
      void handleToggleFullscreen();
    } else {
      performRelativeSeek(side === 'left' ? -10 : 10);
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1 || showingIframe || touchLocked) return;
    if ((e.target as HTMLElement).closest('button, [data-player-ui="true"]')) return;
    const t = e.touches[0];
    touchStartRef.current = {x: t.clientX, y: t.clientY, time: Date.now()};
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1 || showingIframe || touchLocked) return;
    const t = e.changedTouches[0];
    if (Math.abs(t.clientX - start.x) > 18 || Math.abs(t.clientY - start.y) > 18) return;
    if (Date.now() - start.time > 280) return;
    const side = resolveSide(t.clientX);
    const now = Date.now();
    const prev = lastTapRef.current;
    if (side !== 'center' && prev && prev.side === side && now - prev.time < 320) {
      e.preventDefault();
      performRelativeSeek(side === 'left' ? -10 : 10);
      lastTapRef.current = {time: now, x: t.clientX, side};
    } else {
      lastTapRef.current = {time: now, x: t.clientX, side};
    }
  };

  // Timeline Scrubber pointer dragging (touch + mouse)
  const seekFromClientX = (clientX: number) => {
    const bar = progressBarRef.current;
    const video = videoRef.current;
    if (!bar || !video || !Number.isFinite(duration) || duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const target = ratio * duration;
    video.currentTime = target;
    setCurrentTime(target);
  };

  const handleScrubPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    scrubbingRef.current = true;
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
    seekFromClientX(e.clientX);
    revealControls(5000);
  };

  const handleScrubPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const bar = progressBarRef.current;
    if (bar && duration > 0) {
      const rect = bar.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      setHoverTime({ratio, seconds: ratio * duration});
    }
    if (scrubbingRef.current) {
      seekFromClientX(e.clientX);
    }
  };

  const handleScrubPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (scrubbingRef.current) {
      scrubbingRef.current = false;
      try {
        (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      scheduleHideControls(3200);
    }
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
      resumeSeconds: resumePositionRef.current || currentTime || 0,
      autoPlayNext,
      hasNextEpisode,
      nextEpisodeTitle,
      logoUrl,
      watermarkPosition,
      streams,
    });
    videoRef.current?.pause();
    launchNativeMedia3Player(payload);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (bufferedEnd / duration) * 100) : 0;
  const activeQualityText =
    activeQualityLevel === -1
      ? 'تلقائي'
      : qualities.find((q) => q.level === activeQualityLevel)?.label || 'HD';

  return (
    <div className="w-full space-y-2.5">
      <div
        ref={outerRef}
        tabIndex={0}
        data-player-container="true"
        data-player-controls-active={controlsVisible || effectiveFullscreen ? 'true' : 'false'}
        aria-label={`مشغل ايلين: ${title}`}
        onMouseMove={() => {
          if (!showingIframe) revealControls(3500);
        }}
        onClick={handleStageClick}
        onDoubleClick={handleStageDoubleClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        className={
          isCssFullscreen
            ? 'fixed inset-0 z-[120] w-screen h-[100dvh] bg-black overflow-hidden select-none focus:outline-none'
            : 'group relative w-full aspect-video max-h-[76dvh] sm:max-h-[78dvh] lg:max-h-[82dvh] mx-auto rounded-2xl lg:rounded-3xl overflow-hidden bg-black border border-red-500/20 shadow-[0_26px_80px_-20px_rgba(0,0,0,0.95),0_0_40px_-24px_rgba(229,9,20,0.55)] select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2A38]'
        }
      >
        {/* Native HTML5 Video Engine */}
        <video
          ref={videoRef}
          poster={poster || undefined}
          playsInline
          preload="auto"
          className={`w-full h-full bg-black transition-all duration-200 ${
            showingIframe || isLoading || streamError ? 'hidden' : 'block'
          } ${
            aspectMode === 'cover'
              ? 'object-cover'
              : aspectMode === 'fill'
                ? 'object-fill'
                : 'object-contain'
          }`}
          onPlay={() => {
            setIsPlaying(true);
            setIsBuffering(false);
          }}
          onPause={() => {
            setIsPlaying(false);
          }}
          onWaiting={() => setIsBuffering(true)}
          onPlaying={() => setIsBuffering(false)}
          onCanPlay={() => setIsBuffering(false)}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (Number.isFinite(v.duration)) setDuration(v.duration);
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            const cur = v.currentTime || 0;
            const dur = Number.isFinite(v.duration) ? v.duration : 0;
            setCurrentTime(cur);
            if (dur > 0) setDuration(dur);
            if (v.buffered.length > 0) {
              setBufferedEnd(v.buffered.end(v.buffered.length - 1));
            }
            const tick = Math.floor(cur / 5);
            if (tick !== lastSavedTickRef.current && cur > 3) {
              lastSavedTickRef.current = tick;
              resumePositionRef.current = cur;
              onProgressRef.current?.(cur, dur);
            }
          }}
          onVolumeChange={(e) => {
            setVolume(e.currentTarget.volume);
            setIsMuted(e.currentTarget.muted);
          }}
          onEnded={() => {
            setIsPlaying(false);
            const dur = videoRef.current?.duration || duration || 0;
            if (dur > 0) onProgressRef.current?.(dur, dur);
            if (autoPlayNextRef.current && hasNextRef.current && onNextEpisodeRef.current) {
              setAutoNextCountdown(5);
            }
          }}
        />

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

        {/* Watermark strictly pinned to exact rendered video bounds */}
        <div
          className="pointer-events-none absolute z-20 overflow-visible"
          style={
            videoFrameRect && !showingIframe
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
            insideVideoFrame={Boolean(videoFrameRect && !showingIframe)}
            frameWidth={videoFrameRect?.width}
          />
        </div>

        {/* Double-Tap / Remote Seek Ripple HUD */}
        {seekHud && (
          <div
            key={seekHud.seq}
            dir="ltr"
            className={`pointer-events-none absolute top-0 bottom-0 w-[38%] max-w-[340px] flex items-center justify-center z-30 animate-view-enter ${
              seekHud.direction === 'backward'
                ? 'left-0 rounded-r-full bg-gradient-to-r from-red-600/35 via-black/20 to-transparent'
                : 'right-0 rounded-l-full bg-gradient-to-l from-red-600/35 via-black/20 to-transparent'
            }`}
          >
            <div className="flex flex-col items-center gap-1.5 px-5 py-3.5 rounded-2xl bg-black/75 backdrop-blur-md border border-red-500/40 text-white shadow-[0_12px_36px_rgba(229,9,20,0.45)]">
              {seekHud.direction === 'backward' ? (
                <Rewind className="w-7 h-7 sm:w-8 sm:h-8 text-[#FF2A38] fill-[#FF2A38]/30" />
              ) : (
                <FastForward className="w-7 h-7 sm:w-8 sm:h-8 text-[#FF2A38] fill-[#FF2A38]/30" />
              )}
              <span className="text-xs sm:text-sm font-extrabold font-mono-nums">
                {seekHud.direction === 'backward' ? `-${seekHud.seconds}ث` : `+${seekHud.seconds}ث`}
              </span>
            </div>
          </div>
        )}

        {/* Remote Status HUD */}
        {statusHud && (
          <div
            key={statusHud.seq}
            className="pointer-events-none absolute inset-0 flex items-center justify-center z-30"
          >
            <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-black/82 backdrop-blur-md border border-red-500/30 text-white shadow-2xl animate-view-enter">
              {statusHud.kind === 'play' && <Play className="w-5 h-5 text-[#FF2A38] fill-[#FF2A38]" />}
              {statusHud.kind === 'pause' && <Pause className="w-5 h-5 text-[#FF2A38] fill-[#FF2A38]" />}
              {statusHud.kind === 'mute' && <VolumeX className="w-5 h-5 text-zinc-300" />}
              {statusHud.kind === 'volume' && <Volume2 className="w-5 h-5 text-[#FF2A38]" />}
              {statusHud.kind === 'next' && <SkipForward className="w-5 h-5 text-[#F5D393]" />}
              {(statusHud.kind === 'speed' || statusHud.kind === 'aspect') && (
                <SlidersHorizontal className="w-5 h-5 text-[#F5D393]" />
              )}
              <span className="text-xs sm:text-sm font-bold font-mono-nums">{statusHud.label}</span>
              {typeof statusHud.value === 'number' &&
                (statusHud.kind === 'volume' || statusHud.kind === 'mute') && (
                  <div className="w-20 h-1.5 rounded-full bg-white/15 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-l from-[#FF2A38] to-[#9E000A]"
                      style={{width: `${Math.round(statusHud.value * 100)}%`}}
                    />
                  </div>
                )}
            </div>
          </div>
        )}

        {/* Unified Loading Overlay */}
        {isLoading && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#050304]/92 backdrop-blur-md">
            {poster && (
              <img
                src={poster}
                alt={title}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-22"
              />
            )}
            <div className="relative z-10 flex flex-col items-center gap-3.5 text-center px-6">
              <div className="w-12 h-12 rounded-full border-[3px] border-red-500/20 border-t-[#FF2A38] animate-spin shadow-[0_0_24px_rgba(255,30,45,0.4)]" />
              <p className="text-sm sm:text-base font-bold text-[#F5D393]">
                جاري تشغيل مشغل ايلين السينمائي...
              </p>
            </div>
          </div>
        )}

        {/* Mid-playback buffering spinner */}
        {!isLoading && !streamError && !showingIframe && isBuffering && (
          <div className="pointer-events-none absolute inset-0 z-25 flex items-center justify-center">
            <div className="w-11 h-11 rounded-full border-[3px] border-white/15 border-t-[#FF2A38] animate-spin bg-black/35" />
          </div>
        )}

        {/* Error Retry Overlay */}
        {streamError && !isLoading && !showingIframe && (
          <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-[#050304]/95 p-6 text-center gap-4">
            <p className="text-sm sm:text-base lg:text-lg font-semibold text-white max-w-md">
              {streamError}
            </p>
            <button
              type="button"
              onClick={() => {
                retriedUnifiedRef.current = false;
                setStreamError(null);
                setRefreshNonce((n) => n + 1);
                onRefreshServers?.();
              }}
              className="tv-focusable btn-crimson-primary inline-flex items-center gap-2 min-h-[46px] px-6 py-2.5 rounded-full text-white font-bold text-sm cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تحديث البث</span>
            </button>
          </div>
        )}

        {/* Touch Lock Unlock Floating Button (Mobile / Tablet) */}
        {touchLocked && !isLoading && !showingIframe && (
          <button
            type="button"
            data-player-ui="true"
            onClick={(e) => {
              e.stopPropagation();
              setTouchLocked(false);
              revealControls();
            }}
            aria-label="فك قفل اللمس"
            className="tv-focusable absolute top-4 left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-full bg-black/80 backdrop-blur-md border border-[#F5D393]/50 text-[#F5D393] text-xs font-bold shadow-2xl cursor-pointer"
          >
            <Unlock className="w-4 h-4" />
            <span>اضغط لفك القفل</span>
          </button>
        )}

        {/* Embed Fallback Fullscreen Button (Zero Servers / Broadcast Badges) */}
        {!isLoading && showingIframe && (
          <div
            className={`pointer-events-none absolute top-[max(0.7rem,env(safe-area-inset-top))] z-[45] ${
              watermarkPosition === 'top-left'
                ? 'right-[max(0.7rem,env(safe-area-inset-right))]'
                : 'left-[max(0.7rem,env(safe-area-inset-left))]'
            }`}
          >
            <button
              type="button"
              data-player-ui="true"
              onClick={(e) => {
                e.stopPropagation();
                setIsCssFullscreen((v) => !v);
              }}
              aria-label={isCssFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              className="tv-focusable pointer-events-auto inline-flex items-center justify-center min-h-[40px] min-w-[40px] p-2 rounded-xl bg-black/75 hover:bg-black/95 backdrop-blur-md border border-white/15 text-white shadow-xl cursor-pointer"
            >
              {isCssFullscreen ? (
                <Minimize className="w-4 h-4 text-[#FF2A38]" />
              ) : (
                <Maximize className="w-4 h-4 text-[#F5D393]" />
              )}
            </button>
          </div>
        )}

        {/* Sleek Custom Obsidian & Crimson Player Chrome */}
        {!isLoading && !streamError && !showingIframe && !touchLocked && (
          <div
            data-player-ui="true"
            className={`pointer-events-none absolute inset-0 z-30 flex flex-col justify-between transition-opacity duration-250 ${
              controlsVisible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {/* Top Subtle Header Gradient */}
            <div className="bg-gradient-to-b from-black/82 via-black/35 to-transparent px-4 sm:px-6 pt-3.5 sm:pt-5 pb-8 flex items-start justify-between gap-4">
              <div className="min-w-0 max-w-[70%] space-y-0.5">
                <p className="text-xs sm:text-sm lg:text-base font-extrabold text-white truncate drop-shadow-md leading-[1.35]">
                  {title}
                </p>
                {qualities.length > 1 && (
                  <span className="inline-block text-[10px] sm:text-[11px] font-bold font-mono-nums text-[#F5D393]/90">
                    {activeQualityText} · {playbackRate}x
                  </span>
                )}
              </div>
            </div>

            {/* Center Play Button when paused */}
            {!isPlaying && !isBuffering && (
              <div className="flex items-center justify-center">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleTogglePlayPause();
                  }}
                  aria-label="تشغيل الفيديو"
                  className="pointer-events-auto tv-focusable w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#FF2A38] via-[#E50914] to-[#8F0008] border border-white/30 flex items-center justify-center text-white shadow-[0_0_40px_rgba(229,9,20,0.75)] hover:scale-105 active:scale-95 transition-transform cursor-pointer"
                >
                  <Play className="w-7 h-7 sm:w-9 sm:h-9 fill-current mr-0.5" />
                </button>
              </div>
            )}

            {/* Bottom Control Dock (LTR for natural timeline/volume ergonomics) */}
            <div
              dir="ltr"
              className="pointer-events-auto bg-gradient-to-t from-black/95 via-black/70 to-transparent px-3 sm:px-5 lg:px-6 pt-8 pb-3 sm:pb-4 space-y-2"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Tactile Scrubber Progress Bar */}
              <div
                ref={progressBarRef}
                role="slider"
                tabIndex={controlsVisible ? 0 : -1}
                aria-label="شريط التقدم"
                aria-valuemin={0}
                aria-valuemax={Math.floor(duration || 0)}
                aria-valuenow={Math.floor(currentTime || 0)}
                onPointerDown={handleScrubPointerDown}
                onPointerMove={handleScrubPointerMove}
                onPointerUp={handleScrubPointerUp}
                onPointerLeave={() => setHoverTime(null)}
                className="tv-focusable group/bar relative h-5 flex items-center cursor-pointer touch-none rounded-md"
              >
                {hoverTime && (
                  <div
                    className="pointer-events-none absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded-md bg-black/90 border border-white/15 text-[11px] font-bold font-mono-nums text-[#F5D393]"
                    style={{left: `${hoverTime.ratio * 100}%`}}
                  >
                    {formatTime(hoverTime.seconds)}
                  </div>
                )}
                <div className="relative w-full h-1.5 group-hover/bar:h-2 rounded-full bg-white/20 overflow-hidden transition-all">
                  <div
                    className="h-full bg-white/32 rounded-full"
                    style={{width: `${bufferedPct}%`}}
                  />
                  <div
                    className="absolute inset-y-0 left-0 bg-gradient-to-r from-[#9E000A] via-[#E50914] to-[#FF3B47] rounded-full shadow-[0_0_12px_rgba(255,30,45,0.85)]"
                    style={{width: `${progressPct}%`}}
                  />
                </div>
                <div
                  className="pointer-events-none absolute w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-white border-2 border-[#FF1E2D] shadow-[0_0_12px_rgba(255,30,45,0.95)] -translate-x-1/2 transition-transform group-hover/bar:scale-125"
                  style={{left: `${progressPct}%`}}
                />
              </div>

              {/* Control Row */}
              <div className="flex items-center justify-between gap-2 text-white">
                {/* Left cluster: Play, -10, +10, Volume, Time */}
                <div className="flex items-center gap-1 sm:gap-2 min-w-0">
                  <button
                    ref={playBtnRef}
                    type="button"
                    tabIndex={controlsVisible ? 0 : -1}
                    onClick={handleTogglePlayPause}
                    aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                    className="tv-focusable w-9 h-9 sm:w-10 sm:h-10 lg:w-11 lg:h-11 rounded-full bg-gradient-to-br from-[#FF2A38] to-[#9E000A] flex items-center justify-center text-white shadow-[0_0_18px_rgba(229,9,20,0.6)] hover:brightness-110 cursor-pointer shrink-0"
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current ml-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    tabIndex={controlsVisible ? 0 : -1}
                    onClick={() => performRelativeSeek(-10)}
                    aria-label="رجوع 10 ثوانٍ"
                    className="tv-focusable min-w-[36px] h-9 sm:h-10 px-1.5 rounded-xl hover:bg-white/12 flex items-center justify-center text-zinc-100 cursor-pointer shrink-0"
                  >
                    <Rewind className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>

                  <button
                    type="button"
                    tabIndex={controlsVisible ? 0 : -1}
                    onClick={() => performRelativeSeek(10)}
                    aria-label="تقديم 10 ثوانٍ"
                    className="tv-focusable min-w-[36px] h-9 sm:h-10 px-1.5 rounded-xl hover:bg-white/12 flex items-center justify-center text-zinc-100 cursor-pointer shrink-0"
                  >
                    <FastForward className="w-4 h-4 sm:w-5 sm:h-5" />
                  </button>

                  <div className="hidden sm:flex items-center gap-1.5 group/vol">
                    <button
                      type="button"
                      tabIndex={controlsVisible ? 0 : -1}
                      onClick={handleToggleMute}
                      aria-label={isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}
                      className="tv-focusable w-9 h-9 rounded-xl hover:bg-white/12 flex items-center justify-center text-zinc-100 cursor-pointer"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-zinc-400" />
                      ) : (
                        <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (videoRef.current) {
                          videoRef.current.volume = val;
                          videoRef.current.muted = val === 0;
                        }
                        setVolume(val);
                        setIsMuted(val === 0);
                      }}
                      aria-label="مستوى الصوت"
                      className="w-16 lg:w-20 accent-[#FF1E2D] cursor-pointer"
                    />
                  </div>

                  <span className="text-[11px] sm:text-xs lg:text-sm font-mono-nums text-zinc-200 whitespace-nowrap px-1">
                    {formatTime(currentTime)} <span className="text-zinc-500">/</span>{' '}
                    {formatTime(duration)}
                  </span>
                </div>

                {/* Right cluster: Next, Quality, Speed, Aspect, Lock, PiP, Fullscreen */}
                <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
                  {hasNextEpisode && onNextEpisode && (
                    <button
                      type="button"
                      tabIndex={controlsVisible ? 0 : -1}
                      onClick={onNextEpisode}
                      aria-label="الحلقة التالية"
                      title="الحلقة التالية"
                      className="tv-focusable h-9 sm:h-10 px-2.5 rounded-xl bg-white/[0.08] hover:bg-red-600/35 border border-white/10 inline-flex items-center gap-1 text-xs font-bold text-[#F5D393] cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4" />
                      <span className="hidden md:inline">التالية</span>
                    </button>
                  )}

                  {/* Quality Selector Popover */}
                  {qualities.length > 1 && (
                    <div className="relative">
                      <button
                        type="button"
                        tabIndex={controlsVisible ? 0 : -1}
                        onClick={() => setOpenMenu((m) => (m === 'quality' ? 'none' : 'quality'))}
                        aria-label="دقة العرض"
                        className="tv-focusable h-9 sm:h-10 px-2.5 rounded-xl hover:bg-white/12 inline-flex items-center gap-1 text-xs font-bold text-zinc-100 cursor-pointer"
                      >
                        <Settings className="w-4 h-4 text-[#F5D393]" />
                        <span className="hidden sm:inline font-mono-nums">{activeQualityText}</span>
                      </button>
                      {openMenu === 'quality' && (
                        <div
                          dir="rtl"
                          className="absolute bottom-12 right-0 min-w-[130px] rounded-2xl bg-[#100608]/95 backdrop-blur-xl border border-red-500/35 p-1.5 shadow-2xl space-y-1 z-50"
                        >
                          {qualities.map((q) => (
                            <button
                              key={q.level}
                              type="button"
                              onClick={() => handleSelectQuality(q.level, q.label)}
                              className={`tv-focusable w-full px-3 py-2 rounded-xl text-right text-xs font-bold cursor-pointer ${
                                activeQualityLevel === q.level
                                  ? 'bg-[#E50914] text-white'
                                  : 'text-zinc-200 hover:bg-white/10'
                              }`}
                            >
                              {q.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Playback Speed Popover */}
                  <div className="relative">
                    <button
                      type="button"
                      tabIndex={controlsVisible ? 0 : -1}
                      onClick={() => setOpenMenu((m) => (m === 'speed' ? 'none' : 'speed'))}
                      aria-label="سرعة التشغيل"
                      className="tv-focusable h-9 sm:h-10 px-2 rounded-xl hover:bg-white/12 text-xs font-bold font-mono-nums text-zinc-100 cursor-pointer"
                    >
                      {playbackRate}x
                    </button>
                    {openMenu === 'speed' && (
                      <div
                        dir="ltr"
                        className="absolute bottom-12 right-0 min-w-[92px] rounded-2xl bg-[#100608]/95 backdrop-blur-xl border border-red-500/35 p-1.5 shadow-2xl space-y-1 z-50"
                      >
                        {PLAYBACK_SPEEDS.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => handleSelectSpeed(r)}
                            className={`tv-focusable w-full px-3 py-1.5 rounded-xl text-center text-xs font-bold font-mono-nums cursor-pointer ${
                              playbackRate === r
                                ? 'bg-[#E50914] text-white'
                                : 'text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            {r}x
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Aspect Ratio Toggle */}
                  <button
                    type="button"
                    tabIndex={controlsVisible ? 0 : -1}
                    onClick={handleCycleAspect}
                    aria-label="أبعاد الشاشة"
                    title={`الأبعاد: ${ASPECT_LABELS[aspectMode]}`}
                    className="hidden sm:inline-flex tv-focusable h-9 sm:h-10 px-2.5 rounded-xl hover:bg-white/12 items-center text-[11px] font-bold text-zinc-200 cursor-pointer"
                  >
                    {ASPECT_LABELS[aspectMode]}
                  </button>

                  {/* Mobile/Tablet Touch Lock */}
                  <button
                    type="button"
                    tabIndex={controlsVisible ? 0 : -1}
                    onClick={() => {
                      setTouchLocked(true);
                      setOpenMenu('none');
                    }}
                    aria-label="قفل اللمس"
                    className="sm:hidden tv-focusable w-9 h-9 rounded-xl hover:bg-white/12 flex items-center justify-center text-zinc-200 cursor-pointer"
                  >
                    <Lock className="w-4 h-4" />
                  </button>

                  {/* Picture in Picture */}
                  {pipSupported && (
                    <button
                      type="button"
                      tabIndex={controlsVisible ? 0 : -1}
                      onClick={() => void handleTogglePip()}
                      aria-label="نافذة عائمة"
                      className="hidden md:flex tv-focusable w-9 h-9 sm:w-10 sm:h-10 rounded-xl hover:bg-white/12 items-center justify-center text-zinc-200 cursor-pointer"
                    >
                      <PictureInPicture2 className="w-4 h-4" />
                    </button>
                  )}

                  {/* Fullscreen */}
                  <button
                    type="button"
                    tabIndex={controlsVisible ? 0 : -1}
                    onClick={() => void handleToggleFullscreen()}
                    aria-label={effectiveFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
                    className="tv-focusable w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/[0.08] hover:bg-red-600/35 flex items-center justify-center text-white cursor-pointer"
                  >
                    {effectiveFullscreen ? (
                      <Minimize className="w-4 h-4 sm:w-5 sm:h-5 text-[#FF2A38]" />
                    ) : (
                      <Maximize className="w-4 h-4 sm:w-5 sm:h-5 text-[#F5D393]" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Automatic Next-Episode Countdown Overlay */}
        {autoNextCountdown !== null && hasNextEpisode && onNextEpisode && (
          <div className="absolute inset-0 z-[55] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 animate-view-enter">
            <div className="w-full max-w-md rounded-2xl bg-[#100608]/95 border border-red-500/35 p-5 sm:p-6 text-center space-y-4 shadow-2xl">
              <div className="space-y-1">
                <p className="text-xs sm:text-sm font-semibold text-[#F5D393] font-mono-nums">
                  التشغيل التلقائي خلال {autoNextCountdown} ثوانٍ
                </p>
                <h3 className="text-base sm:text-lg font-bold text-white line-clamp-2 leading-[1.35]">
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
                  className="tv-focusable btn-crimson-primary inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-full text-white font-bold text-sm cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                  <span>تشغيل الآن</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAutoNextCountdown(null)}
                  className="tv-focusable inline-flex items-center gap-1.5 min-h-[44px] px-5 py-2.5 rounded-full bg-white/10 hover:bg-white/15 border border-white/15 text-zinc-200 font-medium text-sm cursor-pointer"
                >
                  <X className="w-4 h-4" />
                  <span>إلغاء</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Android TV, Google TV & Tablet Remote Quick Bar */}
      {!isLoading && !streamError && !isCssFullscreen && (
        <div
          data-tv-row="true"
          className="flex flex-wrap items-center justify-center sm:justify-between gap-2 px-3 sm:px-4 py-2.5 rounded-2xl bg-[#100608]/95 border border-red-500/20 shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            {!showingIframe && (
              <>
                <button
                  type="button"
                  onClick={() => performRelativeSeek(10)}
                  aria-label="تقديم 10 ثوانٍ"
                  className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer"
                >
                  <FastForward className="w-4 h-4 text-[#FF2A38]" />
                  <span>+10ث</span>
                </button>
                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                  className="tv-focusable btn-crimson-primary inline-flex items-center justify-center gap-1.5 min-h-[42px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold text-white cursor-pointer"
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
                  className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer"
                >
                  <Rewind className="w-4 h-4 text-[#FF2A38]" />
                  <span>-10ث</span>
                </button>
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-label={isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}
                  className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer"
                >
                  {isMuted ? (
                    <VolumeX className="w-4 h-4 text-zinc-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-[#F5D393]" />
                  )}
                  <span className="hidden sm:inline">{isMuted ? 'مكتوم' : 'الصوت'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleToggleFullscreen()}
              aria-label="ملء الشاشة"
              className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 border border-white/10 text-xs sm:text-sm font-bold text-zinc-100 cursor-pointer"
            >
              <Maximize className="w-4 h-4 text-[#F5D393]" />
              <span>ملء الشاشة</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
            {hasNativeMedia3 && streams.some((s) => s.mode === 'hls' || s.mode === 'mp4') && (
              <button
                type="button"
                onClick={handleOpenNativeMedia3}
                className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-red-600/20 hover:bg-red-600/35 border border-red-500/45 text-xs sm:text-sm font-bold text-[#F5D393] cursor-pointer"
              >
                <Tv className="w-4 h-4" />
                <span>تشغيل بـ Media3 TV</span>
              </button>
            )}
            {hasNextEpisode && onNextEpisode && (
              <button
                type="button"
                onClick={onNextEpisode}
                className="tv-focusable inline-flex items-center justify-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-red-600/25 border border-white/10 text-xs sm:text-sm font-bold text-white cursor-pointer"
              >
                <SkipForward className="w-4 h-4 text-[#F5D393]" />
                <span>الحلقة التالية</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
