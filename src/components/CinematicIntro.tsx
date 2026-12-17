import {useCallback, useEffect, useRef, useState} from 'react';

interface CinematicIntroProps {
  backdropPoster?: string;
  onComplete: () => void;
}

const UHD_BACKDROP = '/assets/splash-backdrop-4k.jpg';
const GENERATED_BACKDROP = '/src/assets/images/intro_turkish_cinema_backdrop_1797533073449.jpg';

export function CinematicIntro({backdropPoster, onComplete}: CinematicIntroProps) {
  const completedRef = useRef(false);
  const [exiting, setExiting] = useState(false);
  const [backdropSrc, setBackdropSrc] = useState<string>(UHD_BACKDROP);
  const [logoSrc, setLogoSrc] = useState('/assets/eilin-logo-cutout.png');

  // Prefer genuine widescreen landscape poster if provided, otherwise keep the true 4K 16:9 cinema scene
  useEffect(() => {
    if (backdropPoster && backdropPoster.includes('-large')) {
      setBackdropSrc(backdropPoster);
    }
  }, [backdropPoster]);

  const finishSplash = useCallback(() => {
    if (completedRef.current) return;
    completedRef.current = true;
    setExiting(true);
    window.setTimeout(() => {
      onComplete();
    }, 450);
  }, [onComplete]);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const timer = window.setTimeout(finishSplash, reducedMotion ? 1000 : 3000);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'Escape') {
        e.preventDefault();
        finishSplash();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [finishSplash]);

  return (
    <div
      onClick={finishSplash}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#05060B] select-none overflow-hidden transition-all duration-500 ease-out cursor-pointer ${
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
        />
      </div>

      {/* Multi-Directional Cinema Contrast Scrims */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05060B] via-[#05060B]/45 to-[#05060B]/75"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(5,6,11,0.38)_0%,rgba(5,6,11,0.85)_85%)]"
      />

      {/* Crimson-Amber Volumetric Spotlight Behind 4K Cutout Logo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[min(92vw,760px)] h-[min(92vw,760px)] rounded-full blur-3xl animate-splash-glow"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(244,63,94,0.36) 0%, rgba(251,146,60,0.22) 40%, rgba(5,6,11,0) 72%)',
        }}
      />

      {/* Responsive Center Stage for Mobile, Tablet, Desktop, 4K & 8K TV */}
      <div className="relative z-10 w-full max-w-3xl px-6 py-[max(1.5rem,env(safe-area-inset-top))] flex flex-col items-center justify-center gap-5 sm:gap-7">
        {/* Horizontal Anamorphic Cinema Flare Beam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[min(88vw,640px)] h-[2px] blur-[1px] animate-splash-beam"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(244,63,94,0.65) 25%, rgba(254,240,138,0.95) 50%, rgba(251,146,60,0.65) 75%, transparent 100%)',
          }}
        />

        {/* Ultra-HD 4K Transparent Cutout Logo */}
        <div className="relative flex items-center justify-center overflow-hidden animate-splash-logo drop-shadow-[0_24px_48px_rgba(244,63,94,0.45)]">
          <img
            src={logoSrc}
            alt="شعار ايلين"
            loading="eager"
            decoding="sync"
            onError={() => setLogoSrc('/assets/eilin-icon-512.png')}
            className="w-[clamp(176px,40vw,380px)] 2xl:w-[clamp(260px,22vw,440px)] max-h-[48dvh] h-auto object-contain select-none"
            referrerPolicy="no-referrer"
          />

          {/* Diagonal Specular Cinema Sheen */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 w-24 animate-splash-sheen"
            style={{
              background:
                'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.26) 50%, transparent 100%)',
            }}
          />
        </div>

        {/* Clean Responsive Subtitle & Cinema Progress Line */}
        <div className="flex flex-col items-center gap-3 text-center animate-splash-title">
          <p className="text-sm sm:text-base lg:text-lg 2xl:text-xl font-medium text-zinc-100 tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
            عالم الدراما والأفلام التركية
          </p>
          <div className="w-32 sm:w-44 h-[2px] rounded-full bg-white/15 overflow-hidden">
            <div className="h-full w-full rounded-full bg-gradient-to-l from-amber-400 via-orange-400 to-rose-500 origin-right animate-splash-bar" />
          </div>
        </div>
      </div>
    </div>
  );
}
