import {useCallback, useEffect, useRef, useState} from 'react';
import Hls from 'hls.js';
import {
  Check,
  FastForward,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Rewind,
  Server,
  Settings,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type {ResolvedStream, WatchServer} from '../types.ts';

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
  watermarkPosition?: 'top-right' | 'top-left';
  onNextEpisode?: () => void;
  onRefreshServers?: () => void;
  onProgress?: (currentTime: number, duration: number) => void;
}

interface QualityLevel {
  index: number;
  label: string;
}

function formatTime(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return '00:00';
  const total = Math.floor(secs);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatQualityLabel(height?: number, idx = 0): string {
  if (!height) return `جودة ${idx + 1}`;
  if (height >= 2160) return '4K · 2160p';
  if (height >= 1440) return '2K · 1440p';
  if (height >= 1080) return 'Full HD · 1080p';
  if (height >= 720) return 'HD · 720p';
  return `${height}p`;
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
  onNextEpisode,
  onRefreshServers,
  onProgress,
}: CinemaPlayerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const seekBarRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const restoredSeekRef = useRef(false);
  const resumePositionRef = useRef(initialTime);
  const lastSavedTickRef = useRef(-1);
  const onProgressRef = useRef(onProgress);
  onProgressRef.current = onProgress;
  const onNextEpisodeRef = useRef(onNextEpisode);
  onNextEpisodeRef.current = onNextEpisode;
  const lastPointerTypeRef = useRef<string>('mouse');
  const isScrubbingRef = useRef(false);

  // Unified stream queue resolved silently on the server
  const [streams, setStreams] = useState<ResolvedStream[]>([]);
  const [streamIdx, setStreamIdx] = useState(0);
  const [loadingStream, setLoadingStream] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [forceProxy, setForceProxy] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [switchingServer, setSwitchingServer] = useState<string | null>(null);
  const retriedUnifiedRef = useRef(false);

  // Native theater player states
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const volumeRef = useRef(1);
  const isMutedRef = useRef(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const playbackRateRef = useRef(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isExpandedFullscreen, setIsExpandedFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showServersMenu, setShowServersMenu] = useState(false);
  const showSettingsRef = useRef(false);
  showSettingsRef.current = showSettings || showServersMenu;
  const [qualities, setQualities] = useState<QualityLevel[]>([]);
  const [activeQuality, setActiveQuality] = useState(-1);

  // Automatic next-episode countdown overlay state
  const [autoNextCountdown, setAutoNextCountdown] = useState<number | null>(null);

  const activeStream = streams[streamIdx] || null;
  const isEffectiveFullscreen = isFullscreen || isExpandedFullscreen;

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHideControls = useCallback(() => {
    clearHideTimer();
    setShowControls(true);
    hideTimerRef.current = window.setTimeout(() => {
      if (showSettingsRef.current || isScrubbingRef.current) return;
      const v = videoRef.current;
      if (v && !v.paused) {
        setShowControls(false);
      }
    }, 3200);
  }, [clearHideTimer]);

  useEffect(() => {
    if (showSettings || showServersMenu) {
      clearHideTimer();
      setShowControls(true);
    } else {
      scheduleHideControls();
    }
  }, [showSettings, showServersMenu, clearHideTimer, scheduleHideControls]);

  useEffect(() => {
    return () => clearHideTimer();
  }, [clearHideTimer]);

  // Reset player stream state cleanly when switching episodes (keeping fullscreen, volume & speed!)
  useEffect(() => {
    resumePositionRef.current = initialTime;
    restoredSeekRef.current = false;
    lastSavedTickRef.current = -1;
    retriedUnifiedRef.current = false;
    setStreams([]);
    setStreamIdx(0);
    setStreamError(null);
    setForceProxy(false);
    setSwitchingServer(null);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setQualities([]);
    setActiveQuality(-1);
    setAutoNextCountdown(null);
    setShowControls(true);
    setShowSettings(false);
    setShowServersMenu(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeUrl]);

  // Silent automatic background stream freshness check every 3 minutes
  useEffect(() => {
    if (!onRefreshServers) return;
    const timer = window.setInterval(() => {
      onRefreshServers();
    }, 3 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [onRefreshServers]);

  // Unified single-player stream resolution (automatically builds failover queue from best sources)
  useEffect(() => {
    if (!episodeUrl || externalLoading) {
      setLoadingStream(true);
      return;
    }

    let cancelled = false;
    setLoadingStream(true);
    setStreamError(null);
    setForceProxy(false);
    setQualities([]);
    setActiveQuality(-1);

    (async () => {
      try {
        const refreshParam = refreshNonce > 0 ? '&refresh=1' : '';
        const res = await fetch(
          `/api/resolve-unified?url=${encodeURIComponent(episodeUrl)}${refreshParam}`,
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

        // Direct fallback via single server list if unified returned empty
        if (servers.length > 0) {
          const fallbackRes = await fetch(
            `/api/resolve-server?name=${encodeURIComponent(servers[0].name)}&id=${encodeURIComponent(servers[0].id)}${refreshParam}`,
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
          setStreamError('تعذر تشغيل البث حالياً، يرجى الضغط على إعادة المحاولة.');
          setLoadingStream(false);
        }
      } catch {
        if (!cancelled) {
          setStreamError('تعذر الاتصال بمصدر البث حالياً، يرجى إعادة المحاولة.');
          setLoadingStream(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [episodeUrl, externalLoading, refreshNonce, servers]);

  // Silent failover inside the single unified player whenever active stream fails
  const advanceSilentFailover = useCallback(() => {
    setForceProxy(false);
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

  // Switch directly to a chosen streaming server inside the player (preserving current playback time)
  const handleSelectServer = useCallback(
    async (serverName: string, serverId?: string) => {
      const video = videoRef.current;
      if (video && Number.isFinite(video.currentTime) && video.currentTime > 3) {
        resumePositionRef.current = video.currentTime;
      }
      restoredSeekRef.current = false;
      setForceProxy(false);
      setStreamError(null);
      setShowSettings(false);
      setShowServersMenu(false);

      const existingIdx = streams.findIndex(
        (s) => s.name.trim().toLowerCase() === serverName.trim().toLowerCase(),
      );
      if (existingIdx !== -1) {
        setStreamIdx(existingIdx);
        return;
      }

      if (!serverId) return;
      setSwitchingServer(serverName);
      try {
        const res = await fetch(
          `/api/resolve-server?name=${encodeURIComponent(serverName)}&id=${encodeURIComponent(serverId)}&refresh=1`,
        );
        if (res.ok) {
          const resolved: ResolvedStream = await res.json();
          if (resolved.mode !== 'unavailable') {
            setStreams((prev) => {
              const next = [...prev, resolved];
              setStreamIdx(next.length - 1);
              return next;
            });
          } else {
            setStreamError(resolved.error || `السيرفر ${serverName} غير متاح حالياً`);
          }
        }
      } catch {
        setStreamError(`تعذر الاتصال بالسيرفر ${serverName}`);
      } finally {
        setSwitchingServer(null);
      }
    },
    [streams],
  );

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

  // Attach HLS or MP4 stream to unified <video> element
  useEffect(() => {
    const video = videoRef.current;
    if (
      !video ||
      !activeStream ||
      externalLoading ||
      activeStream.mode === 'iframe' ||
      activeStream.mode === 'unavailable'
    ) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const useProxyNow = Boolean(activeStream.preferProxy || forceProxy);
    const streamUrl =
      activeStream.mode === 'hls' && useProxyNow && activeStream.proxyUrl
        ? activeStream.proxyUrl
        : activeStream.url;

    const resumeAt = resumePositionRef.current;
    video.volume = volumeRef.current;
    video.muted = isMutedRef.current;
    video.playbackRate = playbackRateRef.current;

    const handleReadyToPlay = () => {
      if (
        !restoredSeekRef.current &&
        resumeAt > 10 &&
        Number.isFinite(video.duration) &&
        video.duration > resumeAt + 10
      ) {
        video.currentTime = resumeAt;
      }
      restoredSeekRef.current = true;
      video.playbackRate = playbackRateRef.current;
      video.play().catch(() => {
        // Browser may require explicit user gesture on initial page load
      });
    };

    const cleanupVideo = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    if (activeStream.mode === 'mp4') {
      video.src = streamUrl;
      video.addEventListener('loadedmetadata', handleReadyToPlay, {once: true});
      return () => {
        video.removeEventListener('loadedmetadata', handleReadyToPlay);
        cleanupVideo();
      };
    }

    if (activeStream.mode === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startPosition: resumeAt > 10 ? resumeAt : -1,
          // Prioritize Full HD / 4K right from first segment on fast connections & 4K displays
          abrEwmaDefaultEstimate: 25_000_000,
          abrBandWidthFactor: 0.95,
          abrBandWidthUpFactor: 0.85,
          capLevelToPlayerSize: false,
          maxBufferLength: 35,
          maxMaxBufferLength: 70,
          manifestLoadingTimeOut: 15000,
          manifestLoadingMaxRetry: 3,
          levelLoadingTimeOut: 15000,
          levelLoadingMaxRetry: 3,
          fragLoadingTimeOut: 20000,
          fragLoadingMaxRetry: 4,
        });
        hlsRef.current = hls;
        hls.loadSource(streamUrl);
        hls.attachMedia(video);

        hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
          const levels = data.levels.map((lvl, idx) => ({
            index: idx,
            label: formatQualityLabel(lvl.height, idx),
          }));
          setQualities(levels);
          // Start on the highest quality level if multiple levels exist
          if (data.levels.length > 0) {
            hls.startLevel = data.levels.length - 1;
          }
          restoredSeekRef.current = true;
          video.volume = volumeRef.current;
          video.muted = isMutedRef.current;
          video.playbackRate = playbackRateRef.current;
          video.play().catch(() => {});
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            if (!useProxyNow && activeStream.proxyUrl) {
              setForceProxy(true);
            } else {
              hls.destroy();
              hlsRef.current = null;
              advanceFailoverRef.current();
            }
          }
        });

        return () => {
          hls.destroy();
          hlsRef.current = null;
          cleanupVideo();
        };
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = activeStream.proxyUrl || streamUrl;
        video.addEventListener('loadedmetadata', handleReadyToPlay, {once: true});
        return () => {
          video.removeEventListener('loadedmetadata', handleReadyToPlay);
          cleanupVideo();
        };
      }
    }
  }, [activeStream, forceProxy, externalLoading]);

  // Listen to native fullscreen state changes (standard + webkit)
  useEffect(() => {
    const onFsChange = () => {
      const doc = document as Document & {webkitFullscreenElement?: Element | null};
      const active = Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        setIsExpandedFullscreen(false);
        try {
          screen.orientation?.unlock?.();
        } catch {
          // Orientation unlock unsupported
        }
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Prevent background scrolling while expanded cinema fullscreen is active
  useEffect(() => {
    if (!isExpandedFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isExpandedFullscreen]);

  // Manual fullscreen ONLY on wrapper containerRef so top-right watermark & controls stay visible
  const enterFullscreen = useCallback(async () => {
    const el = containerRef.current as
      | (HTMLDivElement & {
          webkitRequestFullscreen?: () => Promise<void> | void;
          mozRequestFullScreen?: () => Promise<void> | void;
          msRequestFullscreen?: () => Promise<void> | void;
        })
      | null;
    if (!el) return;

    const doc = document as Document & {webkitFullscreenElement?: Element | null};
    if (document.fullscreenElement || doc.webkitFullscreenElement) return;

    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
        try {
          await (
            screen.orientation as ScreenOrientation & {lock?: (o: string) => Promise<void>}
          )?.lock?.('landscape');
        } catch {
          // Orientation lock unsupported
        }
        return;
      }
      if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
        return;
      }
      if (el.mozRequestFullScreen) {
        await el.mozRequestFullScreen();
        return;
      }
      if (el.msRequestFullscreen) {
        await el.msRequestFullscreen();
        return;
      }
    } catch {
      // Fall through cleanly to full-viewport expanded cinema mode
    }

    setIsExpandedFullscreen(true);
  }, []);

  const exitFullscreen = useCallback(async () => {
    setIsExpandedFullscreen(false);
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore exit fullscreen errors
    }
    try {
      screen.orientation?.unlock?.();
    } catch {
      // Ignore orientation unlock errors
    }
  }, []);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    setShowSettings(false);
    setAutoNextCountdown(null);
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  const handleVideoSurfaceTap = useCallback(
    (e: React.MouseEvent<HTMLVideoElement>) => {
      e.stopPropagation();
      if (showSettingsRef.current) {
        setShowSettings(false);
        scheduleHideControls();
        return;
      }
      if (lastPointerTypeRef.current === 'touch' && !showControls) {
        scheduleHideControls();
        return;
      }
      togglePlay();
    },
    [showControls, scheduleHideControls, togglePlay],
  );

  const seekBy = useCallback(
    (delta: number) => {
      const v = videoRef.current;
      if (!v) return;
      setAutoNextCountdown(null);
      const targetDur = Number.isFinite(v.duration) ? v.duration : 0;
      const nextTime = Math.max(
        0,
        Math.min(targetDur || v.currentTime + delta, v.currentTime + delta),
      );
      v.currentTime = nextTime;
      setCurrentTime(nextTime);
      resumePositionRef.current = nextTime;
      scheduleHideControls();
    },
    [scheduleHideControls],
  );

  const seekToClientX = useCallback((clientX: number) => {
    const bar = seekBarRef.current;
    const v = videoRef.current;
    if (!bar || !v || !Number.isFinite(v.duration) || v.duration <= 0) return;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const nextTime = ratio * v.duration;
    v.currentTime = nextTime;
    setCurrentTime(nextTime);
    resumePositionRef.current = nextTime;
  }, []);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    isMutedRef.current = v.muted;
    setIsMuted(v.muted);
    scheduleHideControls();
  }, [scheduleHideControls]);

  const toggleFullscreen = useCallback(async () => {
    if (isEffectiveFullscreen) {
      await exitFullscreen();
    } else {
      await enterFullscreen();
    }
    scheduleHideControls();
  }, [isEffectiveFullscreen, enterFullscreen, exitFullscreen, scheduleHideControls]);

  const togglePip = useCallback(async () => {
    const v = videoRef.current;
    if (!v || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await v.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP error
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
        return;
      }

      if (e.key === 'MediaTrackNext' && hasNextEpisode && onNextEpisodeRef.current) {
        e.preventDefault();
        onNextEpisodeRef.current();
        return;
      }

      if (!activeStream || activeStream.mode === 'iframe' || activeStream.mode === 'unavailable') {
        return;
      }

      if (e.key === ' ' || e.key === 'k' || e.key === 'MediaPlayPause') {
        if (e.key === ' ' && tag === 'BUTTON') return;
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'MediaPlay') {
        e.preventDefault();
        videoRef.current?.play().catch(() => {});
      } else if (e.key === 'MediaPause') {
        e.preventDefault();
        videoRef.current?.pause();
      } else if (e.key === 'MediaFastForward') {
        e.preventDefault();
        seekBy(10);
      } else if (e.key === 'MediaRewind') {
        e.preventDefault();
        seekBy(-10);
      } else if (
        (e.key === 'ArrowRight' || e.key === 'ArrowLeft') &&
        (target === videoRef.current || target?.dataset.seekBar === 'true')
      ) {
        e.preventDefault();
        seekBy(e.key === 'ArrowRight' ? 10 : -10);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeStream, hasNextEpisode, togglePlay, seekBy, toggleFullscreen, toggleMute]);

  // Capture Escape & Android TV Back key when expanded fullscreen is active
  useEffect(() => {
    if (!isExpandedFullscreen) return;
    const onBackCapture = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (
        e.key === 'Escape' ||
        e.key === 'BrowserBack' ||
        e.key === 'GoBack' ||
        e.key === 'XF86Back' ||
        e.key === 'Backspace'
      ) {
        e.preventDefault();
        e.stopPropagation();
        exitFullscreen();
      }
    };
    window.addEventListener('keydown', onBackCapture, true);
    return () => window.removeEventListener('keydown', onBackCapture, true);
  }, [isExpandedFullscreen, exitFullscreen]);

  const handleQualityChange = (levelIndex: number) => {
    setActiveQuality(levelIndex);
    if (hlsRef.current) {
      hlsRef.current.currentLevel = levelIndex;
    }
    setShowSettings(false);
  };

  const handleRateChange = (rate: number) => {
    setPlaybackRate(rate);
    playbackRateRef.current = rate;
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setShowSettings(false);
  };

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const isLoading = loadingStream || externalLoading;
  const showingIframe = Boolean(activeStream && !isLoading && !streamError && activeStream.mode === 'iframe');
  const iframeSrc = activeStream?.embedUrl || activeStream?.url || '';

  return (
    <div
      ref={containerRef}
      onPointerDown={(e) => {
        lastPointerTypeRef.current = e.pointerType || 'mouse';
        scheduleHideControls();
      }}
      onMouseMove={() => {
        lastPointerTypeRef.current = 'mouse';
        scheduleHideControls();
      }}
      className={
        isExpandedFullscreen
          ? 'fixed inset-0 z-[120] w-screen h-[100dvh] bg-black overflow-hidden group select-none'
          : isFullscreen
            ? 'relative w-screen h-screen bg-black overflow-hidden group select-none'
            : 'relative w-full aspect-video rounded-2xl overflow-hidden bg-black border border-white/10 shadow-[0_24px_80px_-20px_rgba(0,0,0,0.9)] group select-none'
      }
    >
      {/* Persistent Ultra-HD 4K Transparent Cutout Broadcast Watermark Locked in Corner */}
      {showWatermark && (
        <div
          dir="rtl"
          aria-hidden="true"
          className={`pointer-events-none select-none absolute top-[max(0.85rem,env(safe-area-inset-top))] sm:top-[max(1.1rem,env(safe-area-inset-top))] z-40 animate-player-bug ${
            watermarkPosition === 'top-left'
              ? 'left-[max(0.85rem,env(safe-area-inset-left))] sm:left-[max(1.1rem,env(safe-area-inset-left))]'
              : 'right-[max(0.85rem,env(safe-area-inset-right))] sm:right-[max(1.1rem,env(safe-area-inset-right))]'
          }`}
        >
          <div className="relative flex items-center justify-center px-2 py-1.5 rounded-2xl bg-[#07080D]/45 backdrop-blur-md border border-white/[0.1] shadow-[0_10px_30px_-8px_rgba(0,0,0,0.85)] overflow-hidden">
            <div
              className="pointer-events-none absolute -inset-3 rounded-full animate-player-logo-glow"
              style={{
                background:
                  'radial-gradient(circle at 50% 50%, rgba(244,63,94,0.28), rgba(251,146,60,0.16) 45%, transparent 72%)',
              }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 w-12 animate-player-logo-sheen"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.26) 50%, transparent 100%)',
              }}
            />
            <img
              src="/assets/eilin-logo-cutout.png"
              alt="شعار ايلين"
              loading="eager"
              decoding="sync"
              referrerPolicy="no-referrer"
              className="relative h-8 sm:h-10 lg:h-11 2xl:h-12 w-auto object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)] animate-player-logo-float"
            />
          </div>
        </div>
      )}

      {/* Top In-Player Action Bar (Exclusive Server Switcher + Fullscreen in Embed/Active Modes) */}
      {!isLoading && (servers.length > 0 || streams.length > 0) && (
        <div
          className={`pointer-events-none absolute top-[max(0.85rem,env(safe-area-inset-top))] sm:top-[max(1.1rem,env(safe-area-inset-top))] z-30 flex items-center gap-2 transition-opacity duration-200 ${
            watermarkPosition === 'top-left'
              ? 'right-[max(0.85rem,env(safe-area-inset-right))] sm:right-[max(1.1rem,env(safe-area-inset-right))]'
              : 'left-[max(0.85rem,env(safe-area-inset-left))] sm:left-[max(1.1rem,env(safe-area-inset-left))]'
          } ${
            showControls || !isPlaying || showingIframe || showServersMenu
              ? 'opacity-100'
              : 'opacity-0'
          }`}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowSettings(false);
              setShowServersMenu((s) => !s);
            }}
            className="tv-focusable pointer-events-auto inline-flex items-center gap-2 min-h-[40px] px-3 py-2 rounded-xl bg-black/75 hover:bg-black/90 backdrop-blur-md border border-amber-400/35 text-xs sm:text-sm font-semibold text-white shadow-xl cursor-pointer"
          >
            <Server className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="max-w-[140px] truncate">
              {switchingServer
                ? `جاري تشغيل ${switchingServer}...`
                : activeStream?.label || activeStream?.name || 'اختر السيرفر'}
            </span>
          </button>

          {(showingIframe || isEffectiveFullscreen) && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFullscreen();
              }}
              aria-label={isEffectiveFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              className="tv-focusable pointer-events-auto inline-flex items-center gap-1.5 min-h-[40px] min-w-[40px] px-3 py-2 rounded-xl bg-black/75 hover:bg-black/90 backdrop-blur-md border border-white/15 text-xs sm:text-sm font-semibold text-white shadow-xl cursor-pointer"
            >
              {isEffectiveFullscreen ? (
                <>
                  <Minimize className="w-4 h-4 text-amber-400" />
                  <span>تصغير</span>
                </>
              ) : (
                <>
                  <Maximize className="w-4 h-4 text-amber-400" />
                  <span className="hidden sm:inline">ملء الشاشة</span>
                </>
              )}
            </button>
          )}
        </div>
      )}

      {/* Exclusive In-Player Multi-Server Switcher Drawer */}
      {showServersMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-x-3 sm:inset-x-auto sm:left-4 top-16 sm:w-96 max-h-[75%] overflow-y-auto z-40 rounded-2xl bg-[#0D101B]/95 backdrop-blur-xl border border-white/15 p-4 shadow-2xl space-y-3 animate-view-enter"
        >
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
            <div>
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <Server className="w-4 h-4 text-amber-400" />
                <span>سيرفرات البث المتاحة ({Math.max(servers.length, streams.length)})</span>
              </h3>
              <p className="text-[11px] text-zinc-400 mt-0.5">
                التبديل مباشر داخل مشغل ايلين بدون إعلانات
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowServersMenu(false)}
              aria-label="إغلاق قائمة السيرفرات"
              className="tv-focusable min-w-[36px] min-h-[36px] rounded-xl bg-white/5 hover:bg-white/10 flex items-center justify-center text-zinc-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5">
            {(servers.length > 0
              ? servers.map((srv) => {
                  const matchedStream = streams.find(
                    (s) => s.name.trim().toLowerCase() === srv.name.trim().toLowerCase(),
                  );
                  const isActive =
                    activeStream?.name.trim().toLowerCase() === srv.name.trim().toLowerCase();
                  return {
                    key: `${srv.name}-${srv.id}`,
                    name: srv.name,
                    id: srv.id,
                    label: matchedStream?.label || srv.label || srv.name,
                    mode: matchedStream?.mode,
                    quality: matchedStream?.quality,
                    isActive,
                  };
                })
              : streams.map((st, idx) => ({
                  key: `${st.name}-${idx}`,
                  name: st.name,
                  id: st.embedUrl || st.url,
                  label: st.label || st.name,
                  mode: st.mode,
                  quality: st.quality,
                  isActive: idx === streamIdx,
                }))
            ).map((entry) => (
              <button
                key={entry.key}
                type="button"
                onClick={() => handleSelectServer(entry.name, entry.id)}
                className={`tv-focusable w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border text-right transition-all cursor-pointer ${
                  entry.isActive
                    ? 'bg-gradient-to-l from-amber-500/20 to-rose-500/20 border-amber-400 text-white'
                    : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/[0.08] text-zinc-200'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <p className="text-xs sm:text-sm font-bold truncate">{entry.label}</p>
                  <p className="text-[11px] text-zinc-400 flex items-center gap-1.5 mt-0.5">
                    <span>
                      {entry.mode === 'hls'
                        ? 'بث مباشر فائق السرعة HLS'
                        : entry.mode === 'mp4'
                          ? 'ملف مباشر HD MP4'
                          : entry.mode === 'iframe'
                            ? 'مشغل مدمج محمي'
                            : 'جاهز للتشغيل'}
                    </span>
                    {entry.quality && (
                      <>
                        <span>·</span>
                        <span className="text-amber-300 font-mono-nums">{entry.quality}</span>
                      </>
                    )}
                  </p>
                </div>
                {entry.isActive && (
                  <span className="w-6 h-6 rounded-full bg-amber-400 text-black flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                )}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              retriedUnifiedRef.current = false;
              setRefreshNonce((n) => n + 1);
              onRefreshServers?.();
              setShowServersMenu(false);
            }}
            className="tv-focusable w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-amber-300 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>إعادة فحص وتحديث كافة السيرفرات</span>
          </button>
        </div>
      )}

      {/* Unified Loading Overlay */}
      {isLoading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#07080D]/92 backdrop-blur-md">
          {poster && (
            <img
              src={poster}
              alt={title}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-20"
            />
          )}
          <div className="relative z-10 flex flex-col items-center gap-4 text-center px-6">
            <div className="w-12 h-12 rounded-full border-2 border-amber-400/20 border-t-amber-400 animate-spin" />
            <p className="text-base sm:text-lg font-semibold text-white">
              جاري تجهيز البث بأعلى دقة...
            </p>
          </div>
        </div>
      )}

      {/* Unified Error Retry Overlay (only shown if all sources fail) */}
      {streamError && !isLoading && !showingIframe && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#07080D]/95 p-6 text-center">
          <p className="text-base sm:text-lg font-semibold text-white mb-2">{streamError}</p>
          <button
            type="button"
            onClick={() => {
              retriedUnifiedRef.current = false;
              setStreamError(null);
              setRefreshNonce((n) => n + 1);
              if (onRefreshServers) onRefreshServers();
            }}
            className="tv-focusable mt-3 inline-flex items-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-gradient-to-l from-rose-500 to-amber-500 text-white font-semibold text-sm hover:brightness-110 transition-all cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>تحديث البث وإعادة التشغيل</span>
          </button>
        </div>
      )}

      {/* Automatic Next-Episode Countdown Overlay inside Unified Player */}
      {autoNextCountdown !== null && hasNextEpisode && onNextEpisode && (
        <div className="absolute inset-0 z-35 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 animate-view-enter">
          <div className="w-full max-w-md rounded-2xl bg-[#10131F]/95 border border-white/15 p-6 text-center space-y-5 shadow-2xl">
            <div className="space-y-1.5">
              <p className="text-xs sm:text-sm font-medium text-amber-300 font-mono-nums">
                التشغيل التلقائي خلال {autoNextCountdown} ثوانٍ
              </p>
              <h3 className="text-base sm:text-lg font-bold text-white line-clamp-2">
                {nextEpisodeTitle || 'الحلقة التالية'}
              </h3>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setAutoNextCountdown(null);
                  onNextEpisode();
                }}
                className="tv-focusable inline-flex items-center gap-2 min-h-[46px] px-6 py-2.5 rounded-xl bg-gradient-to-l from-rose-600 to-amber-500 text-white font-bold text-sm shadow-lg hover:brightness-110 active:scale-[0.97] cursor-pointer"
              >
                <SkipForward className="w-4 h-4" />
                <span>تشغيل الآن</span>
              </button>
              <button
                type="button"
                onClick={() => setAutoNextCountdown(null)}
                className="tv-focusable inline-flex items-center gap-1.5 min-h-[46px] px-5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-zinc-200 font-medium text-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
                <span>إلغاء</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sandboxed Zero-Popup Embed Fallback (only when direct HLS/MP4 unavailable) */}
      {showingIframe && iframeSrc && (
        <iframe
          key={`${iframeSrc}-${refreshNonce}`}
          src={iframeSrc}
          title={title}
          className="relative z-0 w-full h-full border-0"
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-same-origin allow-presentation"
        />
      )}

      {/* Unified Native Ad-Free HTML5 / HLS Theater Player */}
      {activeStream &&
        !isLoading &&
        !showingIframe &&
        activeStream.mode !== 'iframe' &&
        activeStream.mode !== 'unavailable' && (
          <>
            <video
              ref={videoRef}
              poster={poster || undefined}
              playsInline
              preload="auto"
              controlsList="nodownload"
              onClick={handleVideoSurfaceTap}
              onPlay={() => {
                setIsPlaying(true);
                setAutoNextCountdown(null);
                scheduleHideControls();
              }}
              onPause={() => {
                setIsPlaying(false);
                clearHideTimer();
                setShowControls(true);
              }}
              onEnded={() => {
                setIsPlaying(false);
                clearHideTimer();
                setShowControls(true);
                if (autoPlayNext && hasNextEpisode && onNextEpisodeRef.current) {
                  setAutoNextCountdown(4);
                }
              }}
              onWaiting={() => setIsBuffering(true)}
              onPlaying={() => {
                setIsBuffering(false);
                scheduleHideControls();
              }}
              onCanPlay={() => setIsBuffering(false)}
              onLoadedMetadata={() => {
                const v = videoRef.current;
                if (v && Number.isFinite(v.duration)) {
                  setDuration(v.duration);
                }
              }}
              onTimeUpdate={() => {
                const v = videoRef.current;
                if (!v) return;
                if (!isScrubbingRef.current) {
                  setCurrentTime(v.currentTime);
                }
                if (Number.isFinite(v.duration)) {
                  setDuration(v.duration);
                }
                if (v.currentTime > 5) {
                  resumePositionRef.current = v.currentTime;
                }
                const bucket = Math.floor(v.currentTime / 5);
                if (v.currentTime >= 3 && bucket > lastSavedTickRef.current) {
                  lastSavedTickRef.current = bucket;
                  onProgressRef.current?.(v.currentTime, v.duration || 0);
                }
              }}
              onError={() => {
                const useProxyNow = Boolean(activeStream.preferProxy || forceProxy);
                if (activeStream.mode === 'hls' && !useProxyNow && activeStream.proxyUrl) {
                  setForceProxy(true);
                } else {
                  advanceFailoverRef.current();
                }
              }}
              className="relative z-0 w-full h-full object-contain bg-black cursor-pointer"
            />

            {isBuffering && (
              <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                <div className="w-12 h-12 rounded-full border-2 border-white/20 border-t-amber-400 animate-spin" />
              </div>
            )}

            {!isPlaying && !streamError && autoNextCountdown === null && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  togglePlay();
                }}
                aria-label="تشغيل الفيديو"
                className="tv-focusable absolute inset-0 z-20 m-auto w-20 h-20 rounded-full bg-gradient-to-tr from-rose-600/95 to-amber-500/95 text-white flex items-center justify-center shadow-[0_12px_40px_rgba(244,63,94,0.55)] hover:scale-105 active:scale-95 transition-transform cursor-pointer"
              >
                <Play className="w-9 h-9 fill-current mr-[-3px]" />
              </button>
            )}

            {/* Bottom Controls Overlay */}
            <div
              onClick={(e) => e.stopPropagation()}
              className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/95 via-black/70 to-transparent pt-12 pb-[max(0.75rem,env(safe-area-inset-bottom))] px-4 sm:px-6 transition-opacity duration-200 ${
                showControls || !isPlaying || showSettings
                  ? 'opacity-100'
                  : 'opacity-0 pointer-events-none'
              }`}
            >
              <div dir="ltr" className="mb-3 flex items-center gap-3">
                <span className="text-xs text-zinc-300 font-mono-nums min-w-[46px]">
                  {formatTime(currentTime)}
                </span>
                <div
                  ref={seekBarRef}
                  role="slider"
                  tabIndex={0}
                  data-seek-bar="true"
                  aria-label="شريط التقدم"
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={Math.round(currentTime)}
                  className="tv-focusable relative flex-1 h-4 flex items-center cursor-pointer group/bar touch-none"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    isScrubbingRef.current = true;
                    clearHideTimer();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    seekToClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (!isScrubbingRef.current) return;
                    seekToClientX(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    if (!isScrubbingRef.current) return;
                    isScrubbingRef.current = false;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // Ignore release if not captured
                    }
                    scheduleHideControls();
                  }}
                  onPointerCancel={() => {
                    isScrubbingRef.current = false;
                    scheduleHideControls();
                  }}
                >
                  <div className="relative w-full h-2 bg-white/20 rounded-full">
                    <div
                      className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-rose-500 to-amber-400"
                      style={{width: `${progressPercent}%`}}
                    />
                    <div
                      className="absolute top-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full bg-white shadow opacity-90 sm:opacity-0 sm:group-hover/bar:opacity-100 transition-opacity"
                      style={{left: `calc(${progressPercent}% - 7px)`}}
                    />
                  </div>
                </div>
                <span className="text-xs text-zinc-400 font-mono-nums min-w-[46px] text-right">
                  {formatTime(duration)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 sm:gap-2">
                  <button
                    type="button"
                    onClick={togglePlay}
                    aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                    className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 fill-current" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => seekBy(10)}
                    aria-label="تقديم 10 ثواني"
                    className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <FastForward className="w-5 h-5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => seekBy(-10)}
                    aria-label="ترجيع 10 ثواني"
                    className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    <Rewind className="w-5 h-5" />
                  </button>

                  <div className="flex items-center gap-1.5 mr-1">
                    <button
                      type="button"
                      onClick={toggleMute}
                      aria-label={isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}
                      className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="w-5 h-5 text-rose-400" />
                      ) : (
                        <Volume2 className="w-5 h-5" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setVolume(val);
                        volumeRef.current = val;
                        if (videoRef.current) {
                          videoRef.current.volume = val;
                          videoRef.current.muted = val === 0;
                        }
                        isMutedRef.current = val === 0;
                        setIsMuted(val === 0);
                        scheduleHideControls();
                      }}
                      aria-label="مستوى الصوت"
                      className="hidden sm:block w-20 accent-amber-400 cursor-pointer"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1 sm:gap-2 relative">
                  {hasNextEpisode && onNextEpisode && (
                    <button
                      type="button"
                      onClick={onNextEpisode}
                      className="tv-focusable hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <SkipForward className="w-4 h-4" />
                      <span>الحلقة التالية</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setShowSettings(false);
                      setShowServersMenu((s) => !s);
                    }}
                    aria-label="تبديل السيرفر"
                    className="tv-focusable hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/10 hover:bg-amber-500/20 border border-white/10 text-amber-300 text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Server className="w-4 h-4" />
                    <span>السيرفرات</span>
                  </button>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        setShowServersMenu(false);
                        setShowSettings((s) => !s);
                      }}
                      aria-label="إعدادات الجودة والسرعة"
                      className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <Settings className="w-5 h-5" />
                    </button>

                    {showSettings && (
                      <div className="absolute bottom-14 left-0 w-60 rounded-2xl bg-[#10121B]/95 backdrop-blur-xl border border-white/10 p-3.5 shadow-2xl space-y-3 z-40">
                        {qualities.length > 0 && (
                          <div>
                            <p className="text-xs font-semibold text-zinc-400 mb-1.5">دقة العرض</p>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleQualityChange(-1)}
                                className={`tv-focusable px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                                  activeQuality === -1
                                    ? 'bg-amber-500 text-black font-bold'
                                    : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                                }`}
                              >
                                تلقائي (أعلى دقة)
                              </button>
                              {qualities.map((q) => (
                                <button
                                  key={q.index}
                                  type="button"
                                  onClick={() => handleQualityChange(q.index)}
                                  className={`tv-focusable px-2.5 py-1 rounded-lg text-xs font-mono-nums cursor-pointer ${
                                    activeQuality === q.index
                                      ? 'bg-amber-500 text-black font-bold'
                                      : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                                  }`}
                                >
                                  {q.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        <div>
                          <p className="text-xs font-semibold text-zinc-400 mb-1.5">سرعة التشغيل</p>
                          <div className="flex flex-wrap gap-1.5">
                            {[0.75, 1, 1.25, 1.5].map((r) => (
                              <button
                                key={r}
                                type="button"
                                onClick={() => handleRateChange(r)}
                                className={`tv-focusable px-2.5 py-1 rounded-lg text-xs font-mono-nums cursor-pointer ${
                                  playbackRate === r
                                    ? 'bg-rose-500 text-white font-bold'
                                    : 'bg-white/5 text-zinc-300 hover:bg-white/10'
                                }`}
                              >
                                {r}x
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {typeof document !== 'undefined' && document.pictureInPictureEnabled && (
                    <button
                      type="button"
                      onClick={togglePip}
                      aria-label="نافذة عائمة"
                      className="tv-focusable hidden sm:flex min-w-[44px] min-h-[44px] rounded-xl items-center justify-center text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      <PictureInPicture2 className="w-5 h-5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={toggleFullscreen}
                    aria-label={isEffectiveFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
                    className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-white hover:bg-white/10 transition-colors cursor-pointer"
                  >
                    {isEffectiveFullscreen ? (
                      <Minimize className="w-5 h-5" />
                    ) : (
                      <Maximize className="w-5 h-5" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
    </div>
  );
}
