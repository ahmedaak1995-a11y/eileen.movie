import {useEffect, useMemo, useRef, useState} from 'react';
import type {IntroEffect, IntroTextEffect} from '../types.ts';
import {
  DEFAULT_INTRO_VIDEO_URL,
  EILIN_LOGO_FALLBACK,
  EILIN_LOGO_URL,
} from '../lib/branding.ts';

interface CinematicIntroProps {
  backdropPoster?: string;
  durationMs?: number;
  subtitle?: string;
  siteName?: string;
  logoUrl?: string;
  effect?: IntroEffect;
  textEffect?: IntroTextEffect;
  videoUrl?: string;
  onComplete: () => void;
}

const UHD_BACKDROP = '/assets/splash-backdrop-4k.jpg';

const TEXT_EFFECT_CLASS: Record<IntroTextEffect, string> = {
  'word-cascade': 'intro-fx-word-cascade',
  'typewriter-cinema': 'intro-fx-typewriter-cinema',
  'blur-emerge': 'intro-fx-blur-emerge',
  'gold-shimmer': 'intro-fx-gold-shimmer',
  'split-curtain': 'intro-fx-split-curtain',
  'neon-pulse': 'intro-fx-neon-pulse',
  'zoom-impact': 'intro-fx-zoom-impact',
  'rise-dramatic': 'intro-fx-rise-dramatic',
  'letter-spread': 'intro-fx-letter-spread',
  'wave-drift': 'intro-fx-wave-drift',
};

export function CinematicIntro({
  backdropPoster,
  durationMs = 4200,
  subtitle = 'عالم الدراما التركية',
  siteName = 'ايلين',
  logoUrl = EILIN_LOGO_URL,
  effect = 'crimson-burst',
  textEffect = 'word-cascade',
  videoUrl,
  onComplete,
}: CinematicIntroProps) {
  const [exiting, setExiting] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [backdropSrc, setBackdropSrc] = useState<string>(UHD_BACKDROP);
  const [resolvedLogo, setResolvedLogo] = useState<string>(logoUrl || EILIN_LOGO_URL);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const activeVideoUrl = (videoUrl || '').trim() || DEFAULT_INTRO_VIDEO_URL;
  const activeTextClass = TEXT_EFFECT_CLASS[textEffect] || TEXT_EFFECT_CLASS['word-cascade'];
  const isWordLevel =
    textEffect === 'word-cascade' ||
    textEffect === 'blur-emerge' ||
    textEffect === 'zoom-impact' ||
    textEffect === 'rise-dramatic' ||
    textEffect === 'wave-drift';

  useEffect(() => {
    setResolvedLogo(logoUrl || EILIN_LOGO_URL);
  }, [logoUrl]);

  useEffect(() => {
    setVideoFailed(false);
    setVideoReady(false);
  }, [activeVideoUrl]);

  useEffect(() => {
    if (backdropPoster && backdropPoster.includes('-large')) {
      setBackdropSrc(backdropPoster);
    }
  }, [backdropPoster]);

  // Attempt immediate silent inline playback across iOS Safari, Android WebView & Smart TVs
  useEffect(() => {
    const el = videoRef.current;
    if (!el || videoFailed) return;
    el.muted = true;
    el.defaultMuted = true;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        // Fallback smoothly to animated 4K backdrop if autoplay policy blocks video
        setVideoFailed(true);
      });
    }
  }, [activeVideoUrl, videoFailed]);

  const safeDuration = Math.max(1800, Math.min(8000, durationMs));

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const effectiveMs = reducedMotion ? 1000 : safeDuration;
    const exitStartMs = Math.max(600, effectiveMs - 520);

    const exitTimer = window.setTimeout(() => setExiting(true), exitStartMs);
    const doneTimer = window.setTimeout(() => onComplete(), effectiveMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
      document.body.style.overflow = prevOverflow;
    };
  }, [onComplete, safeDuration]);

  const subtitleWords = useMemo(
    () => (subtitle || '').trim().split(/\s+/).filter(Boolean),
    [subtitle],
  );

  const logoAnimName = effect === 'cinema-zoom' ? 'fx-lens-deep' : 'splashLogoCinema';
  const cleanTitle = (siteName || 'ايلين').trim() || 'ايلين';

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#050304] select-none overflow-hidden transition-all duration-500 ease-out ${
        exiting ? 'opacity-0 scale-[1.04] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      aria-label="مقدمة منصة ايلين"
      role="dialog"
      aria-modal="true"
    >
      {/* Real Text-Free Turkish Drama Video Background */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <img
          src={backdropSrc}
          alt=""
          loading="eager"
          decoding="sync"
          referrerPolicy="no-referrer"
          onError={() => setBackdropSrc(UHD_BACKDROP)}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 animate-splash-poster ${
            videoReady && !videoFailed ? 'opacity-0' : 'opacity-55'
          }`}
          style={{animationDuration: `${safeDuration}ms`}}
        />
        {!videoFailed && (
          <video
            ref={videoRef}
            src={activeVideoUrl}
            poster={UHD_BACKDROP}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            disableRemotePlayback
            onCanPlay={() => setVideoReady(true)}
            onPlaying={() => setVideoReady(true)}
            onError={() => setVideoFailed(true)}
            className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 ${
              videoReady ? 'opacity-80 scale-[1.02]' : 'opacity-0'
            }`}
          />
        )}
      </div>

      {/* Deep Obsidian + Crimson Cinematic Vignette Scrims */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050304] via-[#0B0205]/45 to-[#050304]/85"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(229,9,20,0.2)_0%,rgba(5,3,4,0.68)_62%,#050304_100%)]"
      />

      {/* Volumetric Crimson Spotlight Behind the Official App Icon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[min(92vw,680px)] h-[min(92vw,680px)] rounded-full blur-3xl animate-splash-burst"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(255,30,45,0.46) 0%, rgba(160,0,15,0.26) 44%, rgba(5,3,4,0) 74%)',
        }}
      />

      {/* Subtle Cinema Letterbox Framing */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 right-0 h-[clamp(16px,4vh,42px)] bg-gradient-to-b from-black/80 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 right-0 h-[clamp(16px,4vh,42px)] bg-gradient-to-t from-black/80 to-transparent"
      />

      {/* Center Focus Stage — Icon Above Video & Creative Text Reveal */}
      <div className="relative z-10 w-full max-w-4xl px-6 py-[max(1.5rem,env(safe-area-inset-top))] flex flex-col items-center justify-center gap-6 sm:gap-8">
        {/* Horizontal Anamorphic Crimson Light Flare */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[46%] -translate-y-1/2 w-[min(90vw,680px)] h-[2px] blur-[1px] animate-splash-beam"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(229,9,20,0.8) 26%, rgba(255,240,240,0.98) 50%, rgba(229,9,20,0.8) 74%, transparent 100%)',
          }}
        />

        {/* Official Eileen App Icon — Front & Center Over Live Video */}
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-3.5 rounded-[2.4rem] border border-red-500/45 wm-pulse-ring"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-6 rounded-[2.8rem] bg-red-600/20 blur-2xl animate-splash-glow"
          />
          <div
            className="relative rounded-[1.9rem] sm:rounded-[2.4rem] p-1 bg-gradient-to-br from-[#FF3040] via-[#7A0008] to-[#FF1E2D]/70 shadow-[0_28px_80px_-8px_rgba(229,9,20,0.82)] overflow-hidden"
            style={{
              animationName: logoAnimName,
              animationDuration: `${Math.min(safeDuration, 2600)}ms`,
              animationTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
              animationFillMode: 'forwards',
            }}
          >
            <img
              src={resolvedLogo}
              alt={cleanTitle}
              loading="eager"
              decoding="sync"
              onError={() => setResolvedLogo(EILIN_LOGO_FALLBACK)}
              className="w-[clamp(118px,26vw,216px)] aspect-square rounded-[1.65rem] sm:rounded-[2.1rem] object-cover select-none block"
              referrerPolicy="no-referrer"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-24 animate-splash-sheen"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.38) 50%, transparent 100%)',
              }}
            />
          </div>
        </div>

        {/* Creative Admin-Controlled Text Stage ("ايلين" + "عالم الدراما التركية") */}
        <div dir="rtl" className="flex flex-col items-center gap-3 text-center">
          <h1
            className={`text-3xl sm:text-5xl lg:text-6xl font-black text-white tracking-wide drop-shadow-[0_6px_28px_rgba(229,9,20,0.72)] ${activeTextClass}`}
            style={{animationDelay: '220ms'}}
          >
            {cleanTitle}
          </h1>

          {/* Accent Divider Line */}
          <div
            aria-hidden="true"
            className="w-24 sm:w-36 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#FF2A38] to-transparent animate-splash-beam"
          />

          {isWordLevel ? (
            <p className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-base sm:text-xl lg:text-2xl font-bold text-red-50/95 drop-shadow-[0_3px_16px_rgba(0,0,0,0.95)]">
              {subtitleWords.map((word, idx) => (
                <span
                  key={`${word}-${idx}`}
                  className={`inline-block ${activeTextClass}`}
                  style={{animationDelay: `${500 + idx * 160}ms`}}
                >
                  {word}
                </span>
              ))}
            </p>
          ) : (
            <p
              className={`text-base sm:text-xl lg:text-2xl font-bold text-red-50/95 drop-shadow-[0_3px_16px_rgba(0,0,0,0.95)] ${activeTextClass}`}
              style={{animationDelay: '520ms'}}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
