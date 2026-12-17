import {useCallback, useEffect, useRef, useState} from 'react';
import Hls from 'hls.js';
import {
  FastForward,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Rewind,
  Server,
  Settings,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {ResolvedStream, WatchServer} from '../types.ts';

interface CinemaPlayerProps {
  episodeUrl: string;
  title: string;
  poster: string;
  servers: WatchServer[];
  initialTime?: number;
  hasNextEpisode?: boolean;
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

export function CinemaPlayer({
  episodeUrl,
  title,
  poster,
  servers,
  initialTime = 0,
  hasNextEpisode,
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
  const lastPointerTypeRef = useRef<string>('mouse');
  const isScrubbingRef = useRef(false);

  const [activeServerIdx, setActiveServerIdx] = useState(0);
  const [resolved, setResolved] = useState<ResolvedStream | null>(null);
  const [loadingServer, setLoadingServer] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [forceProxy, setForceProxy] = useState(false);
  const [useServerEmbed, setUseServerEmbed] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [unavailableServers, setUnavailableServers] = useState<Record<number, boolean>>({});
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // Native player states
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
  const showSettingsRef = useRef(false);
  showSettingsRef.current = showSettings;
  const [qualities, setQualities] = useState<QualityLevel[]>([]);
  const [activeQuality, setActiveQuality] = useState(-1);

  const activeServer = servers[activeServerIdx] || servers[0] || null;
  const isEffectiveFullscreen = isFullscreen || isExpandedFullscreen;
  const retriedRefreshRef = useRef<Record<number, boolean>>({});
  const activeServerKeyRef = useRef<string | null>(null);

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

  // Keep controls visible while settings menu is open; reschedule once closed
  useEffect(() => {
    if (showSettings) {
      clearHideTimer();
      setShowControls(true);
    } else {
      scheduleHideControls();
    }
  }, [showSettings, clearHideTimer, scheduleHideControls]);

  useEffect(() => {
    return () => clearHideTimer();
  }, [clearHideTimer]);

  // Reset player state ONLY when switching to a different episode/movie
  useEffect(() => {
    resumePositionRef.current = initialTime;
    restoredSeekRef.current = false;
    lastSavedTickRef.current = -1;
    retriedRefreshRef.current = {};
    activeServerKeyRef.current = null;
    setActiveServerIdx(0);
    setResolved(null);
    setStreamError(null);
    setForceProxy(false);
    setUseServerEmbed(false);
    setUnavailableServers({});
    setStatusNote(null);
    setIsPlaying(false);
    setIsBuffering(false);
    setCurrentTime(0);
    setDuration(0);
    setShowControls(true);
    setShowSettings(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeUrl]);

  // If servers list refreshes silently in the background, preserve active server index cleanly
  useEffect(() => {
    if (!activeServerKeyRef.current || servers.length === 0) return;
    const matchedIdx = servers.findIndex(
      (s) => `${s.name}:${s.id}` === activeServerKeyRef.current,
    );
    if (matchedIdx !== -1 && matchedIdx !== activeServerIdx) {
      setActiveServerIdx(matchedIdx);
    }
  }, [servers, activeServerIdx]);

  // Silent automatic background server refresh every 3 minutes while watching
  useEffect(() => {
    if (!onRefreshServers) return;
    const timer = window.setInterval(() => {
      onRefreshServers();
    }, 3 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [onRefreshServers]);

  const moveToNextAvailableServer = useCallback(
    (failedIdx: number, reason?: string) => {
      if (!retriedRefreshRef.current[failedIdx]) {
        retriedRefreshRef.current[failedIdx] = true;
        setRefreshNonce((n) => n + 1);
        return;
      }

      setUnavailableServers((prev) => {
        const nextMap = {...prev, [failedIdx]: true};
        let nextIdx = -1;
        for (let i = 0; i < servers.length; i++) {
          const candidateIdx = (failedIdx + 1 + i) % servers.length;
          if (!nextMap[candidateIdx]) {
            nextIdx = candidateIdx;
            break;
          }
        }
        if (nextIdx !== -1 && nextIdx !== failedIdx) {
          setStatusNote(reason || `تم الانتقال تلقائياً إلى ${servers[nextIdx].label}`);
          setActiveServerIdx(nextIdx);
        } else {
          setStreamError('تعذر تشغيل هذا السيرفر حالياً، يرجى اختيار سيرفر آخر من القائمة.');
          setLoadingServer(false);
        }
        return nextMap;
      });
    },
    [servers],
  );

  const moveToNextRef = useRef(moveToNextAvailableServer);
  moveToNextRef.current = moveToNextAvailableServer;

  const activeServerName = activeServer?.name || '';
  const activeServerId = activeServer?.id || '';

  // Resolve the selected server via backend
  useEffect(() => {
    if (!activeServerName || !activeServerId) {
      setLoadingServer(false);
      setStreamError('لا توجد سيرفرات متوفرة لهذا المحتوى حالياً');
      return;
    }

    activeServerKeyRef.current = `${activeServerName}:${activeServerId}`;
    let cancelled = false;
    setLoadingServer(true);
    setStreamError(null);
    setForceProxy(false);
    setUseServerEmbed(false);
    setQualities([]);
    setActiveQuality(-1);
    setIsPlaying(false);
    setIsBuffering(false);
    restoredSeekRef.current = false;

    (async () => {
      try {
        const shouldBypass = refreshNonce > 0 || Boolean(retriedRefreshRef.current[activeServerIdx]);
        const refreshParam = shouldBypass ? '&refresh=1' : '';
        const res = await fetch(
          `/api/resolve-server?name=${encodeURIComponent(activeServerName)}&id=${encodeURIComponent(activeServerId)}${refreshParam}`,
        );
        if (!res.ok) throw new Error('تعذر تجهيز السيرفر');
        const data: ResolvedStream = await res.json();
        if (cancelled) return;

        if (data.mode === 'unavailable') {
          moveToNextRef.current(
            activeServerIdx,
            `السيرفر ${activeServerName} غير متاح، جاري التبديل تلقائياً...`,
          );
          return;
        }

        setResolved(data);
        setLoadingServer(false);
      } catch {
        if (!cancelled) {
          moveToNextRef.current(activeServerIdx);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeServerName, activeServerId, activeServerIdx, refreshNonce]);

  useEffect(() => {
    if (!statusNote) return;
    const t = window.setTimeout(() => setStatusNote(null), 4000);
    return () => window.clearTimeout(t);
  }, [statusNote]);

  // Attach HLS or MP4 stream to <video> when resolved stream changes
  useEffect(() => {
    const video = videoRef.current;
    if (
      !video ||
      !resolved ||
      useServerEmbed ||
      resolved.mode === 'iframe' ||
      resolved.mode === 'unavailable'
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

    const useProxyNow = Boolean(resolved.preferProxy || forceProxy);
    const streamUrl =
      resolved.mode === 'hls' && useProxyNow && resolved.proxyUrl
        ? resolved.proxyUrl
        : resolved.url;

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
        // Browser may require explicit user tap for unmuted autoplay
      });
    };

    const cleanupVideo = () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    };

    if (resolved.mode === 'mp4') {
      video.src = streamUrl;
      video.addEventListener('loadedmetadata', handleReadyToPlay, {once: true});
      return () => {
        video.removeEventListener('loadedmetadata', handleReadyToPlay);
        cleanupVideo();
      };
    }

    if (resolved.mode === 'hls') {
      if (Hls.isSupported()) {
        const hls = new Hls({
          enableWorker: true,
          lowLatencyMode: false,
          startPosition: resumeAt > 10 ? resumeAt : -1,
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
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
            label: lvl.height ? `${lvl.height}p` : `جودة ${idx + 1}`,
          }));
          setQualities(levels);
          restoredSeekRef.current = true;
          video.volume = volumeRef.current;
          video.muted = isMutedRef.current;
          video.playbackRate = playbackRateRef.current;
          video.play().catch(() => {});
        });

        hls.on(Hls.Events.ERROR, (_evt, data) => {
          if (data.fatal) {
            if (!useProxyNow && resolved.proxyUrl) {
              setForceProxy(true);
            } else {
              hls.destroy();
              hlsRef.current = null;
              moveToNextRef.current(activeServerIdx);
            }
          }
        });

        return () => {
          hls.destroy();
          hlsRef.current = null;
          cleanupVideo();
        };
      } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = resolved.proxyUrl || streamUrl;
        video.addEventListener('loadedmetadata', handleReadyToPlay, {once: true});
        return () => {
          video.removeEventListener('loadedmetadata', handleReadyToPlay);
          cleanupVideo();
        };
      }
    }
  }, [resolved, forceProxy, useServerEmbed, activeServerIdx]);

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

  // Manual fullscreen ONLY on wrapper containerRef (never <video> natively) so logo & controls remain intact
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
          await (screen.orientation as ScreenOrientation & {lock?: (o: string) => Promise<void>})?.lock?.(
            'landscape',
          );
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
        // First touch tap only reveals controls without accidentally pausing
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
      const targetDur = Number.isFinite(v.duration) ? v.duration : 0;
      const nextTime = Math.max(0, Math.min(targetDur || v.currentTime + delta, v.currentTime + delta));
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

      if (!resolved || useServerEmbed || resolved.mode === 'iframe' || resolved.mode === 'unavailable') {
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
        // Seek bar is dir="ltr": ArrowRight moves forward (+10s), ArrowLeft moves back (-10s)
        seekBy(e.key === 'ArrowRight' ? 10 : -10);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        toggleMute();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [resolved, useServerEmbed, togglePlay, seekBy, toggleFullscreen, toggleMute]);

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
  const showingIframe =
    Boolean(resolved && !loadingServer && !streamError) &&
    (resolved?.mode === 'iframe' || (useServerEmbed && Boolean(resolved?.embedUrl)));
  const iframeSrc = useServerEmbed && resolved?.embedUrl ? resolved.embedUrl : resolved?.url || '';

  return (
    <div className="space-y-4">
      {/* Main Theater Player Frame */}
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
        {/* Persistent Animated Top-Right Eilin Watermark Locked in Exact Same Corner Across All Players & States */}
        <div
          dir="rtl"
          aria-hidden="true"
          className="pointer-events-none select-none absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] sm:top-[max(1rem,env(safe-area-inset-top))] sm:right-[max(1rem,env(safe-area-inset-right))] z-40 animate-player-bug"
        >
          <div className="relative p-[1.5px] rounded-2xl overflow-hidden shadow-[0_10px_32px_-8px_rgba(244,63,94,0.45)]">
            <div
              className="pointer-events-none absolute -inset-6 animate-player-logo-orbit"
              style={{
                background:
                  'conic-gradient(from 0deg, transparent 0deg, rgba(251,146,60,0.85) 60deg, rgba(244,63,94,0.85) 120deg, transparent 190deg, transparent 360deg)',
              }}
            />

            <div className="relative flex items-center gap-2.5 px-3 py-1.5 rounded-[14px] bg-[#080A11]/80 backdrop-blur-md overflow-hidden">
              <div
                className="pointer-events-none absolute -inset-2 rounded-full animate-player-logo-glow"
                style={{
                  background:
                    'radial-gradient(circle at 80% 50%, rgba(244,63,94,0.32), rgba(251,146,60,0.18) 45%, transparent 72%)',
                }}
              />

              <div
                className="pointer-events-none absolute inset-y-0 w-10 animate-player-logo-sheen"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.32) 50%, transparent 100%)',
                }}
              />

              <div className="relative w-7 h-7 sm:w-9 sm:h-9 rounded-xl overflow-hidden shadow-[0_0_18px_rgba(251,146,60,0.4)] animate-player-logo-float shrink-0">
                <img
                  src="/assets/aistudio/1796920955082_66d80271.png"
                  alt="شعار ايلين"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>

              <span className="relative text-xs sm:text-sm font-bold tracking-tight bg-gradient-to-l from-amber-200 via-white to-rose-200 bg-clip-text text-transparent drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                ايلين
              </span>
            </div>
          </div>
        </div>

        {/* Top-Left Corner Controls (Fullscreen for Embed/Expanded & Server Switch Status) */}
        <div className="pointer-events-none absolute top-[max(0.75rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))] sm:top-[max(1rem,env(safe-area-inset-top))] sm:left-[max(1rem,env(safe-area-inset-left))] z-30 flex flex-col items-start gap-2">
          {(showingIframe || isEffectiveFullscreen) && !loadingServer && !streamError && (
            <button
              type="button"
              onClick={toggleFullscreen}
              aria-label={isEffectiveFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
              className={`tv-focusable pointer-events-auto inline-flex items-center gap-1.5 min-h-[40px] min-w-[40px] px-3 py-2 rounded-xl bg-black/75 hover:bg-black/90 backdrop-blur-md border border-white/15 text-xs sm:text-sm font-semibold text-white shadow-xl transition-opacity duration-200 cursor-pointer ${
                showControls || !isPlaying || showingIframe
                  ? 'opacity-100'
                  : 'opacity-0 pointer-events-none'
              }`}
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

          {statusNote && (
            <div className="px-3.5 py-2 rounded-xl bg-black/80 backdrop-blur-md border border-amber-400/30 text-xs font-medium text-amber-200 shadow-lg">
              {statusNote}
            </div>
          )}
        </div>

        {loadingServer && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#07080D]/90 backdrop-blur-md">
            {poster && (
              <img
                src={poster}
                alt={title}
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover opacity-20 blur-sm"
              />
            )}
            <div className="relative z-10 flex flex-col items-center gap-4 text-center px-6">
              <div className="w-12 h-12 rounded-full border-2 border-amber-400/20 border-t-amber-400 animate-spin" />
              <div>
                <p className="text-base sm:text-lg font-semibold text-white">
                  جاري تجهيز البث المباشر...
                </p>
                {activeServer && (
                  <p className="text-xs sm:text-sm text-zinc-400 mt-1">{activeServer.label}</p>
                )}
              </div>
            </div>
          </div>
        )}

        {streamError && !loadingServer && !showingIframe && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#07080D]/95 p-6 text-center">
            <p className="text-base sm:text-lg font-semibold text-white mb-2">{streamError}</p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-3">
              <button
                type="button"
                onClick={() => {
                  retriedRefreshRef.current = {};
                  setUnavailableServers({});
                  setStreamError(null);
                  setRefreshNonce((n) => n + 1);
                  if (onRefreshServers) onRefreshServers();
                }}
                className="tv-focusable inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-l from-rose-500 to-amber-500 text-white font-semibold text-sm hover:brightness-110 transition-all cursor-pointer"
              >
                <span>إعادة المحاولة</span>
              </button>
            </div>
          </div>
        )}

        {/* Mode 1: Sandboxed Zero-Popup Embed Iframe */}
        {showingIframe && iframeSrc && (
          <iframe
            key={`${activeServer?.name}-${iframeSrc}-${refreshNonce}`}
            src={iframeSrc}
            title={title}
            className="relative z-0 w-full h-full border-0"
            allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
            allowFullScreen
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin allow-presentation allow-forms"
          />
        )}

        {/* Mode 2: Native Ad-Free HTML5 / HLS Theater Player */}
        {resolved &&
          !showingIframe &&
          resolved.mode !== 'iframe' &&
          resolved.mode !== 'unavailable' && (
            <>
              <video
                ref={videoRef}
                poster={poster || undefined}
                playsInline
                preload="auto"
                onClick={handleVideoSurfaceTap}
                onPlay={() => {
                  setIsPlaying(true);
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
                  const useProxyNow = Boolean(resolved.preferProxy || forceProxy);
                  if (resolved.mode === 'hls' && !useProxyNow && resolved.proxyUrl) {
                    setForceProxy(true);
                  } else {
                    moveToNextRef.current(activeServerIdx);
                  }
                }}
                className="relative z-0 w-full h-full object-contain bg-black cursor-pointer"
              />

              {isBuffering && !loadingServer && (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
                  <div className="w-12 h-12 rounded-full border-2 border-white/20 border-t-amber-400 animate-spin" />
                </div>
              )}

              {!isPlaying && !loadingServer && !streamError && (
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
                      {isPlaying ? (
                        <Pause className="w-5 h-5" />
                      ) : (
                        <Play className="w-5 h-5 fill-current" />
                      )}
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

                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowSettings((s) => !s)}
                        aria-label="إعدادات الجودة والسرعة"
                        className="tv-focusable min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-zinc-200 hover:bg-white/10 transition-colors cursor-pointer"
                      >
                        <Settings className="w-5 h-5" />
                      </button>

                      {showSettings && (
                        <div className="absolute bottom-14 left-0 w-56 rounded-2xl bg-[#10121B]/95 backdrop-blur-xl border border-white/10 p-3 shadow-2xl space-y-3 z-40">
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
                                  تلقائي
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

      {/* All Servers Switcher Bar */}
      <div className="rounded-2xl bg-[#10121B] border border-white/[0.07] p-3.5 sm:p-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-white mb-3">
          <Server className="w-4 h-4 text-amber-400 shrink-0" />
          <span>سيرفرات المشاهدة المتوفرة</span>
        </div>

        <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
          {servers.map((srv, idx) => {
            const isActive = idx === activeServerIdx;
            const isUnavailable = Boolean(unavailableServers[idx]);
            return (
              <button
                key={`${srv.name}-${srv.id}`}
                type="button"
                onClick={() => {
                  setUnavailableServers((prev) => {
                    const next = {...prev};
                    delete next[idx];
                    return next;
                  });
                  setUseServerEmbed(false);
                  setActiveServerIdx(idx);
                  setStreamError(null);
                }}
                className={`tv-focusable min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer border ${
                  isActive
                    ? 'bg-gradient-to-l from-rose-500/20 to-amber-500/20 border-amber-400/60 text-white shadow-[0_6px_20px_-6px_rgba(251,146,60,0.45)]'
                    : isUnavailable
                      ? 'bg-[#12141E] border-white/[0.04] text-zinc-500 hover:text-zinc-300'
                      : 'bg-[#161925] border-white/[0.06] text-zinc-300 hover:text-white hover:bg-[#1E2233]'
                }`}
              >
                {srv.label}
                {isUnavailable ? ' (غير متاح)' : ''}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
