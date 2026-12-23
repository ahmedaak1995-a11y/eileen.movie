import {useEffect, useMemo, useRef, useState, type CSSProperties} from 'react';
import type {IntroEffect, IntroTextEffect} from '../types.ts';
import {
  DEFAULT_INTRO_VIDEO_URL,
  EILIN_LOGO_FALLBACK,
  EILIN_LOGO_URL,
} from '../lib/branding.ts';

interface CinematicIntroProps {
  backdropPoster?: string;
  backdropUrl?: string;
  durationMs?: number;
  subtitle?: string;
  ribbonText?: string;
  showRibbon?: boolean;
  showLogo?: boolean;
  logoScale?: number;
  bgOverlayOpacity?: number;
  videoOpacity?: number;
  showDivider?: boolean;
  showSkipButton?: boolean;
  siteName?: string;
  logoUrl?: string;
  effect?: IntroEffect;
  textEffect?: IntroTextEffect;
  titleEffect?: IntroTextEffect;
  glowColor?: string;
  textSize?: 'sm' | 'md' | 'lg';
  showFilmstrip?: boolean;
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
  'cinema-gold-dust': 'intro-fx-cinema-gold-dust',
  'crimson-slice': 'intro-fx-crimson-slice',
  'filmstrip-roll': 'intro-fx-filmstrip-roll',
  'mirror-reflect': 'intro-fx-mirror-reflect',
  'ember-rise': 'intro-fx-ember-rise',
  'royal-stamp': 'intro-fx-royal-stamp',
  'glitch-cinema': 'intro-fx-glitch-cinema',
  'spotlight-sweep': 'intro-fx-spotlight-sweep',
};

const TITLE_SIZE_CLASS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'text-3xl sm:text-4xl lg:text-5xl',
  md: 'text-4xl sm:text-5xl lg:text-6xl',
  lg: 'text-5xl sm:text-6xl lg:text-7xl',
};

const SUBTITLE_SIZE_CLASS: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'text-sm sm:text-base lg:text-lg',
  md: 'text-base sm:text-xl lg:text-2xl',
  lg: 'text-lg sm:text-2xl lg:text-3xl',
};

export function CinematicIntro({
  backdropPoster,
  backdropUrl,
  durationMs = 4200,
  subtitle = 'عالم الدراما التركية',
  ribbonText = 'عمل أصلي · جودة 4K HDR',
  showRibbon = true,
  showLogo = true,
  logoScale = 1,
  bgOverlayOpacity = 0.72,
  videoOpacity = 0.72,
  showDivider = true,
  showSkipButton = false,
  siteName = 'ايلين',
  logoUrl = EILIN_LOGO_URL,
  effect = 'crimson-burst',
  textEffect = 'word-cascade',
  titleEffect = 'gold-shimmer',
  glowColor = '#FF1E2D',
  textSize = 'md',
  showFilmstrip = true,
  videoUrl,
  onComplete,
}: CinematicIntroProps) {
  const defaultBackdrop = (backdropUrl || '').trim() || UHD_BACKDROP;
  const [exiting, setExiting] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);
  const [backdropSrc, setBackdropSrc] = useState<string>(defaultBackdrop);
  const [resolvedLogo, setResolvedLogo] = useState<string>(logoUrl || EILIN_LOGO_URL);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const activeVideoUrl = (videoUrl || '').trim() || DEFAULT_INTRO_VIDEO_URL;
  const activeTextClass = TEXT_EFFECT_CLASS[textEffect] || TEXT_EFFECT_CLASS['word-cascade'];
  const activeTitleClass = TEXT_EFFECT_CLASS[titleEffect] || TEXT_EFFECT_CLASS['gold-shimmer'];
  const safeGlow = /^#[0-9a-fA-F]{3,8}$/.test(glowColor.trim()) ? glowColor.trim() : '#FF1E2D';
  const safeLogoScale = Math.max(0.65, Math.min(1.45, Number(logoScale) || 1));
  const safeOverlayOpacity = Math.max(0.2, Math.min(0.95, Number(bgOverlayOpacity) || 0.72));
  const safeVideoOpacity = Math.max(0.15, Math.min(1, Number(videoOpacity) || 0.72));

  const isWordLevel =
    textEffect === 'word-cascade' ||
    textEffect === 'blur-emerge' ||
    textEffect === 'zoom-impact' ||
    textEffect === 'rise-dramatic' ||
    textEffect === 'wave-drift' ||
    textEffect === 'filmstrip-roll';

  useEffect(() => {
    setResolvedLogo(logoUrl || EILIN_LOGO_URL);
  }, [logoUrl]);

  useEffect(() => {
    setVideoFailed(false);
    setVideoReady(false);
  }, [activeVideoUrl]);

  useEffect(() => {
    setBackdropSrc(defaultBackdrop);
  }, [defaultBackdrop]);

  useEffect(() => {
    if (backdropPoster && backdropPoster.includes('-large') && !(backdropUrl || '').trim()) {
      setBackdropSrc(backdropPoster);
    }
  }, [backdropPoster, backdropUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || videoFailed) return;
    el.muted = true;
    el.defaultMuted = true;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => {
        setVideoFailed(true);
      });
    }
  }, [activeVideoUrl, videoFailed]);

  const safeDuration = Math.max(1800, Math.min(12000, durationMs));

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const effectiveMs = reducedMotion ? 1000 : safeDuration;
    const exitStartMs = Math.max(600, effectiveMs - 560);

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

  const logoAnimName =
    effect === 'cinema-zoom'
      ? 'fx-lens-deep'
      : effect === 'anamorphic-rise'
        ? 'introTextRiseDramatic'
        : 'splashLogoCinema';
  const cleanTitle = (siteName || 'ايلين').trim() || 'ايلين';

  const glowVars = {
    '--intro-glow': safeGlow,
  } as CSSProperties;

  return (
    <div
      style={glowVars}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#050304] select-none overflow-hidden transition-all duration-500 ease-out ${
        exiting ? 'opacity-0 scale-[1.04] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      aria-label="مقدمة منصة ايلين"
      role="dialog"
      aria-modal="true"
    >
      {/* Live Turkish Drama Video Layer */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <img
          src={backdropSrc}
          alt=""
          loading="eager"
          decoding="sync"
          referrerPolicy="no-referrer"
          onError={() => setBackdropSrc(UHD_BACKDROP)}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 animate-splash-poster ${
            videoReady && !videoFailed ? 'opacity-0' : 'opacity-52'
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
            className="absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 scale-[1.03]"
            style={{opacity: videoReady ? safeVideoOpacity : 0}}
          />
        )}
      </div>

      {/* Deep Obsidian + Custom Glow Vignette Scrims */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `linear-gradient(to top, #050304 0%, rgba(11,2,5,${Math.min(0.9, safeOverlayOpacity * 0.62)}) 50%, rgba(5,3,4,${Math.min(0.96, safeOverlayOpacity * 1.15)}) 100%)`,
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background: `radial-gradient(circle at 50% 45%, ${safeGlow}33 0%, rgba(5,3,4,${safeOverlayOpacity}) 62%, #050304 100%)`,
        }}
      />

      {/* Signature Cinema Filmstrip Top & Bottom Framing */}
      {showFilmstrip && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 right-0 h-7 sm:h-9 bg-black/82 border-b border-white/10 flex items-center overflow-hidden"
          >
            <div className="w-full h-3 opacity-35 hero-filmstrip-corner" />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 right-0 h-7 sm:h-9 bg-black/82 border-t border-white/10 flex items-center overflow-hidden"
          >
            <div className="w-full h-3 opacity-35 hero-filmstrip-corner" />
          </div>
        </>
      )}

      {/* Volumetric Spotlight Orb */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[min(94vw,720px)] h-[min(94vw,720px)] rounded-full blur-3xl animate-splash-burst"
        style={{
          background: `radial-gradient(circle at 50% 50%, ${safeGlow}66 0%, ${safeGlow}22 44%, rgba(5,3,4,0) 74%)`,
        }}
      />

      {/* Skip text hidden by default — controlled strictly from Admin Dashboard */}
      {showSkipButton && (
        <button
          type="button"
          onClick={() => {
            setExiting(true);
            window.setTimeout(() => onComplete(), 180);
          }}
          className="tv-focusable fixed bottom-10 sm:bottom-12 left-5 sm:left-8 z-20 px-4 py-1.5 rounded-full bg-black/45 hover:bg-black/75 border border-white/20 text-xs font-bold text-zinc-200 hover:text-white backdrop-blur-md transition-all cursor-pointer"
        >
          تخطي
        </button>
      )}

      {/* Center Creative Stage */}
      <div className="relative z-10 w-full max-w-4xl px-6 py-[max(1.5rem,env(safe-area-inset-top))] flex flex-col items-center justify-center gap-5 sm:gap-7">
        {/* Horizontal Anamorphic Flare Beam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[44%] -translate-y-1/2 w-[min(92vw,720px)] h-[2px] blur-[1px] animate-splash-beam"
          style={{
            background: `linear-gradient(90deg, transparent 0%, ${safeGlow}CC 26%, rgba(255,244,225,0.98) 50%, ${safeGlow}CC 74%, transparent 100%)`,
          }}
        />

        {/* Metallic Silver + Glowing Crimson Official Logo */}
        {showLogo && (
          <div
            className="relative flex items-center justify-center"
            style={{transform: `scale(${safeLogoScale})`}}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-3 rounded-[2.4rem] border-2 wm-pulse-ring"
              style={{borderColor: `${safeGlow}80`}}
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-6 rounded-[2.8rem] blur-2xl animate-splash-glow"
              style={{backgroundColor: `${safeGlow}33`}}
            />
            <div
              className="relative rounded-[1.95rem] sm:rounded-[2.45rem] p-1 overflow-hidden shadow-2xl"
              style={{
                background: `linear-gradient(135deg, ${safeGlow} 0%, #550006 52%, #F5D393 100%)`,
                boxShadow: `0 28px 80px -8px ${safeGlow}CC`,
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
                className="w-[clamp(116px,26vw,210px)] aspect-square rounded-[1.7rem] sm:rounded-[2.15rem] object-cover select-none block"
                referrerPolicy="no-referrer"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-24 animate-splash-sheen"
                style={{
                  background:
                    'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.42) 50%, transparent 100%)',
                }}
              />
            </div>
          </div>
        )}

        {/* Filmstrip Ribbon Tag */}
        {showRibbon && (ribbonText || '').trim() && (
          <span className="filmstrip-ribbon px-5 py-1 rounded-sm text-[11px] sm:text-xs font-extrabold tracking-wide text-white shadow-lg">
            {ribbonText.trim()}
          </span>
        )}

        {/* Admin-Controlled Title & Subtitle Text Effects (generous Arabic line-height) */}
        <div dir="rtl" className="flex flex-col items-center gap-3 text-center overflow-visible">
          <h1
            className={`${TITLE_SIZE_CLASS[textSize]} font-black leading-[1.35] py-1 px-2 text-white tracking-wide ${activeTitleClass}`}
            style={{
              animationDelay: '220ms',
              filter: `drop-shadow(0 6px 28px ${safeGlow}AA)`,
            }}
          >
            {cleanTitle}
          </h1>

          {/* Gold-Crimson Accent Divider */}
          {showDivider && (
            <div
              aria-hidden="true"
              className="w-28 sm:w-44 h-[2px] rounded-full animate-splash-beam"
              style={{
                background: `linear-gradient(90deg, transparent, ${safeGlow}, #F5D393, ${safeGlow}, transparent)`,
              }}
            />
          )}

          {isWordLevel ? (
            <p
              className={`flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 font-bold leading-[1.45] py-0.5 text-red-50/95 drop-shadow-[0_3px_16px_rgba(0,0,0,0.95)] ${SUBTITLE_SIZE_CLASS[textSize]}`}
            >
              {subtitleWords.map((word, idx) => (
                <span
                  key={`${word}-${idx}`}
                  className={`inline-block py-0.5 ${activeTextClass}`}
                  style={{animationDelay: `${480 + idx * 150}ms`}}
                >
                  {word}
                </span>
              ))}
            </p>
          ) : (
            <p
              className={`font-bold leading-[1.45] py-1 px-2 text-red-50/95 drop-shadow-[0_3px_16px_rgba(0,0,0,0.95)] ${SUBTITLE_SIZE_CLASS[textSize]} ${activeTextClass}`}
              style={{animationDelay: '500ms'}}
            >
              {subtitle}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
