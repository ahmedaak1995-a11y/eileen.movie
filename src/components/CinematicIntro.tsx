import {useCallback, useEffect, useRef, useState} from 'react';

interface CinematicIntroProps {
  backdropPoster?: string;
  onComplete: () => void;
}

const FALLBACK_BACKDROP = '/assets/splash-backdrop.jpg';
const CACHED_POSTER_KEY = 'eilin_splash_poster_v1';

function getInitialBackdrop(propPoster?: string): string {
  if (propPoster) return propPoster;
  try {
    const saved = localStorage.getItem(CACHED_POSTER_KEY);
    if (saved) return saved;
  } catch {
    // Ignore storage access errors
  }
  return FALLBACK_BACKDROP;
}

export function CinematicIntro({backdropPoster, onComplete}: CinematicIntroProps) {
  const completedRef = useRef(false);
  const [exiting, setExiting] = useState(false);
  const [posterSrc, setPosterSrc] = useState<string>(() => getInitialBackdrop(backdropPoster));
  const [logoSrc, setLogoSrc] = useState('/assets/eilin-logo-cutout.png');

  useEffect(() => {
    if (backdropPoster) {
      setPosterSrc(backdropPoster);
      try {
        localStorage.setItem(CACHED_POSTER_KEY, backdropPoster);
      } catch {
        // Ignore storage write errors
      }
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
      {/* Giant Fullscreen Turkish Drama Poster Backdrop */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <img
          src={posterSrc}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => {
            if (posterSrc !== FALLBACK_BACKDROP) {
              setPosterSrc(FALLBACK_BACKDROP);
            }
          }}
          className="w-full h-full object-cover object-[50%_22%] animate-splash-poster"
        />
      </div>

      {/* Multi-Directional Cinema Contrast Scrims so Logo Pops Over Any Poster */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05060B] via-[#05060B]/58 to-[#05060B]/80"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(5,6,11,0.45)_0%,rgba(5,6,11,0.88)_85%)]"
      />

      {/* Crimson-Amber Volumetric Cinema Spotlight Behind Cutout Logo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute w-[min(92vw,680px)] h-[min(92vw,680px)] rounded-full blur-3xl animate-splash-glow"
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(244,63,94,0.38) 0%, rgba(251,146,60,0.24) 40%, rgba(5,6,11,0) 72%)',
        }}
      />

      {/* Responsive Center Stage for All Viewports (Mobile, Tablet, Desktop, TV) */}
      <div className="relative z-10 w-full max-w-2xl px-6 py-[max(1.5rem,env(safe-area-inset-top))] flex flex-col items-center justify-center gap-5 sm:gap-7">
        {/* Horizontal Anamorphic Cinema Flare Beam */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 -translate-y-1/2 w-[min(88vw,560px)] h-[2px] blur-[1px] animate-splash-beam"
          style={{
            background:
              'linear-gradient(90deg, transparent 0%, rgba(244,63,94,0.65) 25%, rgba(254,240,138,0.95) 50%, rgba(251,146,60,0.65) 75%, transparent 100%)',
          }}
        />

        {/* Cutout Transparent Logo with 3D Cinema Focus-Pull & Specular Sweep */}
        <div className="relative flex items-center justify-center overflow-hidden animate-splash-logo">
          <img
            src={logoSrc}
            alt="شعار ايلين"
            onError={() => setLogoSrc('/assets/aistudio/1796920955082_66d80271.png')}
            className="w-[clamp(168px,42vw,340px)] max-h-[46dvh] h-auto object-contain select-none"
            referrerPolicy="no-referrer"
          />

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

        {/* Clean Responsive Subtitle & Cinema Progress Line */}
        <div className="flex flex-col items-center gap-3 text-center animate-splash-title">
          <p className="text-sm sm:text-base lg:text-lg font-medium text-zinc-200 tracking-wide drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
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
