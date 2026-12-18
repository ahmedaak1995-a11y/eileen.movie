import {useEffect, useState} from 'react';
import {Sparkles} from 'lucide-react';

interface CinematicIntroProps {
  backdropPoster?: string;
  durationMs?: number;
  subtitle?: string;
  onComplete: () => void;
}

const UHD_BACKDROP = '/assets/splash-backdrop-4k.jpg';
const GENERATED_BACKDROP = '/src/assets/images/intro_turkish_cinema_backdrop_1797533073449.jpg';

export function CinematicIntro({
  backdropPoster,
  durationMs = 2600,
  subtitle = 'عالم الدراما والأفلام التركية',
  onComplete,
}: CinematicIntroProps) {
  const [exiting, setExiting] = useState(false);
  const [backdropSrc, setBackdropSrc] = useState<string>(UHD_BACKDROP);
  const [logoSrc, setLogoSrc] = useState('/assets/eilin-logo-cutout.png');

  const safeDuration = Math.max(1600, Math.min(8000, durationMs));

  // Prefer genuine widescreen landscape poster if provided, otherwise keep the true 4K 16:9 cinema scene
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
    const exitStartMs = Math.max(500, effectiveMs - 450);

    const exitTimer = window.setTimeout(() => setExiting(true), exitStartMs);
    const doneTimer = window.setTimeout(() => onComplete(), effectiveMs);

    return () => {
      window.clearTimeout(exitTimer);
      window.clearTimeout(doneTimer);
      document.body.style.overflow = prevOverflow;
    };
  }, [onComplete, safeDuration]);

  return (
    <div
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#05060B] select-none overflow-hidden transition-all duration-500 ease-out ${
        exiting ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      aria-label="شاشة بداية تطبيق ايلين"
      role="dialog"
      aria-modal="true"
    >
      {/* True 4K Widescreen Turkish Drama Cinematic Backdrop */}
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
          className="w-full h-full object-cover object-center animate-splash-poster"
          style={{animationDuration: `${safeDuration}ms`}}
        />
      </div>

      {/* Multi-Directional Cinema Contrast Scrims */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05060B] via-[#05060B]/48 to-[#05060B]/78"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(5,6,11,0.34)_0%,rgba(5,6,11,0.88)_85%)]"
      />

      {/* Crimson-Amber Volumetric Spotlight Behind 4K Cutout Logo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[min(92vw,760px)] h-[min(92vw,760px)] rounded-full blur-3xl animate-splash-glow"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(244,63,94,0.38) 0%, rgba(251,146,60,0.24) 40%, rgba(5,6,11,0) 72%)',
        }}
      />

      {/* Responsive Center Stage for Mobile, Tablet, Desktop, 4K & 8K TV */}
      <div className="relative z-10 w-full max-w-3xl px-6 py-[max(1.5rem,env(safe-area-inset-top))] flex flex-col items-center justify-center gap-6 sm:gap-8">
        {/* Horizontal Anamorphic Cinema Flare Beam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[min(88vw,640px)] h-[2px] blur-[1px] animate-splash-beam"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(244,63,94,0.65) 25%, rgba(254,240,138,0.95) 50%, rgba(251,146,60,0.65) 75%, transparent 100%)',
          }}
        />

        {/* Crisp Ultra-HD 4K Transparent Cutout Logo */}
        <div className="relative flex items-center justify-center overflow-hidden">
          <div className="animate-splash-logo drop-shadow-[0_24px_48px_rgba(244,63,94,0.45)]">
            <img
              src={logoSrc}
              alt="شعار ايلين"
              loading="eager"
              decoding="sync"
              onError={() => setLogoSrc('/assets/eilin-icon-512.png')}
              className="w-[clamp(180px,38vw,380px)] 2xl:w-[clamp(260px,22vw,440px)] max-h-[44dvh] h-auto object-contain select-none"
              referrerPolicy="no-referrer"
            />
          </div>

          {/* Diagonal Specular Cinema Sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-24 animate-splash-sheen"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.28) 50%, transparent 100%)',
            }}
          />
        </div>

        {/* Clean Responsive Subtitle & Cinema Progress Beam */}
        <div className="flex flex-col items-center gap-3 text-center animate-splash-title">
          <div className="flex items-center gap-2 text-sm sm:text-base lg:text-lg 2xl:text-xl font-medium text-zinc-100 tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
            <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
            <p>{subtitle}</p>
          </div>
          <div className="w-36 sm:w-48 h-[3px] rounded-full bg-white/15 overflow-hidden">
            <div
              className="h-full w-full rounded-full bg-gradient-to-l from-amber-400 via-orange-400 to-rose-500 origin-right animate-splash-bar"
              style={{animationDuration: `${safeDuration}ms`}}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
