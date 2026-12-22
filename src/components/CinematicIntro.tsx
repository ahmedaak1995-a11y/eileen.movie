import {useEffect, useMemo, useState} from 'react';
import type {IntroEffect} from '../types.ts';
import {EILIN_LOGO_FALLBACK, EILIN_LOGO_URL} from '../lib/branding.ts';

interface CinematicIntroProps {
  backdropPoster?: string;
  durationMs?: number;
  subtitle?: string;
  siteName?: string;
  logoUrl?: string;
  effect?: IntroEffect;
  onComplete: () => void;
}

const UHD_BACKDROP = '/assets/splash-backdrop-4k.jpg';
const GENERATED_BACKDROP = '/src/assets/images/intro_turkish_cinema_backdrop_1797533073449.jpg';

export function CinematicIntro({
  backdropPoster,
  durationMs = 3000,
  subtitle = 'عالم الدراما والأفلام التركية',
  siteName = 'ايلين',
  logoUrl = EILIN_LOGO_URL,
  effect = 'crimson-burst',
  onComplete,
}: CinematicIntroProps) {
  const [exiting, setExiting] = useState(false);
  const [backdropSrc, setBackdropSrc] = useState<string>(UHD_BACKDROP);
  const [resolvedLogo, setResolvedLogo] = useState<string>(logoUrl || EILIN_LOGO_URL);

  useEffect(() => {
    if (logoUrl) setResolvedLogo(logoUrl);
  }, [logoUrl]);

  const safeDuration = Math.max(1800, Math.min(8000, durationMs));

  useEffect(() => {
    if (backdropPoster && backdropPoster.includes('-large')) {
      setBackdropSrc(backdropPoster);
    }
  }, [backdropPoster]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const effectiveMs = reducedMotion ? 900 : safeDuration;
    const exitStartMs = Math.max(600, effectiveMs - 480);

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
      : effect === 'focus-reveal'
        ? 'splashLogoCinema'
        : effect === 'anamorphic-rise'
          ? 'splashLogoCinema'
          : 'splashLogoCinema';

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#050304] select-none overflow-hidden transition-all duration-500 ease-out ${
        exiting ? 'opacity-0 scale-[1.04] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      aria-label="شاشة بداية منصة ايلين"
      role="dialog"
      aria-modal="true"
    >
      {/* Subtle Background Atmosphere matching the Obsidian + Crimson platform */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <img
          src={backdropSrc}
          alt=""
          loading="eager"
          decoding="sync"
          referrerPolicy="no-referrer"
          onError={() => {
            if (backdropSrc === UHD_BACKDROP) {
              setBackdropSrc(GENERATED_BACKDROP);
            } else {
              setBackdropSrc(UHD_BACKDROP);
            }
          }}
          className="w-full h-full object-cover object-center opacity-28 animate-splash-poster"
          style={{animationDuration: `${safeDuration}ms`}}
        />
      </div>

      {/* Deep Obsidian + Crimson Vignette Scrims */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050304] via-[#0E0306]/70 to-[#050304]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_46%,rgba(229,9,20,0.22)_0%,rgba(5,3,4,0.86)_65%,#050304_100%)]"
      />

      {/* Volumetric Crimson Spotlight Behind the New App Icon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[min(92vw,680px)] h-[min(92vw,680px)] rounded-full blur-3xl animate-splash-burst"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(255,30,45,0.44) 0%, rgba(160,0,15,0.26) 42%, rgba(5,3,4,0) 74%)',
        }}
      />

      {/* Center Stage */}
      <div className="relative z-10 w-full max-w-3xl px-6 py-[max(1.5rem,env(safe-area-inset-top))] flex flex-col items-center justify-center gap-6 sm:gap-8">
        {/* Horizontal Anamorphic Crimson Light Beam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[44%] -translate-y-1/2 w-[min(86vw,620px)] h-[2px] blur-[1px] animate-splash-beam"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(229,9,20,0.75) 28%, rgba(255,235,235,0.95) 50%, rgba(229,9,20,0.75) 72%, transparent 100%)',
          }}
        />

        {/* New Attached App Icon — Clean Rounded Square with Crimson Glow */}
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-3 rounded-[2.2rem] border border-red-500/35 wm-pulse-ring"
          />
          <div
            className="relative rounded-[1.85rem] sm:rounded-[2.3rem] p-1 bg-gradient-to-br from-[#FF2A38] via-[#7A0008] to-[#FF1E2D]/60 shadow-[0_24px_64px_-10px_rgba(229,9,20,0.75)] overflow-hidden"
            style={{
              animationName: logoAnimName,
              animationDuration: `${Math.min(safeDuration, 2600)}ms`,
              animationTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)',
              animationFillMode: 'forwards',
            }}
          >
            <img
              src={resolvedLogo}
              alt={siteName}
              loading="eager"
              decoding="sync"
              onError={() => setResolvedLogo(EILIN_LOGO_FALLBACK)}
              className="w-[clamp(112px,26vw,210px)] aspect-square rounded-[1.6rem] sm:rounded-[2rem] object-cover select-none block"
              referrerPolicy="no-referrer"
            />
            {/* Diagonal Specular Sheen */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-24 animate-splash-sheen"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.34) 50%, transparent 100%)',
              }}
            />
          </div>
        </div>

        {/* Pure Cinematic Word-by-Word Reveal (No Loading Bar & No Sparkle Icon) */}
        <div className="flex flex-col items-center gap-3 text-center">
          <h1
            className="text-2xl sm:text-4xl lg:text-5xl font-extrabold text-white tracking-wide drop-shadow-[0_4px_24px_rgba(229,9,20,0.55)] animate-splash-word"
            style={{animationDelay: '220ms'}}
          >
            {siteName}
          </h1>

          <div
            dir="rtl"
            className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-sm sm:text-lg lg:text-xl font-medium text-red-50/92 drop-shadow-[0_2px_12px_rgba(0,0,0,0.95)]"
          >
            {subtitleWords.map((word, idx) => (
              <span
                key={`${word}-${idx}`}
                className="inline-block animate-splash-word"
                style={{animationDelay: `${480 + idx * 140}ms`}}
              >
                {word}
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
