import {useRef, useState} from 'react';
import {Film, Play, Tv} from 'lucide-react';
import type {MediaItem} from '../types.ts';

interface MediaCardProps {
  item: MediaItem;
  onSelect: (item: MediaItem) => void;
  index?: number;
}

export function MediaCard({item, onSelect, index = 0}: MediaCardProps) {
  const cardRef = useRef<HTMLButtonElement>(null);
  const [tilt, setTilt] = useState({rx: 0, ry: 0, mx: 50, my: 50});
  const [imgError, setImgError] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) {
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - y) * 7,
      ry: (x - 0.5) * 7,
      mx: x * 100,
      my: y * 100,
    });
  };

  const resetTilt = () => {
    setTilt({rx: 0, ry: 0, mx: 50, my: 50});
  };

  const typeLabel =
    item.type === 'movie' ? 'فيلم مترجم' : item.type === 'series' ? 'مسلسل كامل' : 'حلقة جديدة';

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={() => onSelect(item)}
      onMouseMove={handleMouseMove}
      onMouseLeave={resetTilt}
      style={{
        transform: `perspective(800px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        animationDelay: `${Math.min(index * 36, 320)}ms`,
      }}
      className="tv-focusable animate-card-drop group relative flex flex-col text-right rounded-2xl bg-[#10121B] border border-white/[0.06] overflow-hidden transition-all duration-200 ease-out hover:border-amber-400/45 hover:shadow-[0_18px_38px_-14px_rgba(251,146,60,0.28)] active:scale-[0.97] focus-visible:border-amber-400 cursor-pointer w-full"
    >
      {/* Poster Container */}
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#161925]">
        {item.poster && !imgError ? (
          <img
            src={item.poster}
            alt={item.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-[#191D2D] via-[#111420] to-[#0A0C12] text-zinc-400">
            {item.type === 'movie' ? (
              <Film className="w-9 h-9 text-amber-400/70 mb-2" />
            ) : (
              <Tv className="w-9 h-9 text-rose-400/70 mb-2" />
            )}
            <span className="text-xs text-center font-medium line-clamp-2 text-zinc-300">
              {item.title}
            </span>
          </div>
        )}

        {/* Measured Contrast Scrim */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07080D] via-[#07080D]/20 to-transparent opacity-90" />

        {/* Dynamic Radial Hover Spotlight */}
        <div
          className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
          style={{
            background: `radial-gradient(240px circle at ${tilt.mx}% ${tilt.my}%, rgba(251,146,60,0.18), transparent 70%)`,
          }}
        />

        {/* Episode Number Indicator */}
        {item.episodeNumber && (
          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/75 backdrop-blur-md border border-white/10 text-xs font-semibold text-amber-300 font-mono-nums">
            ح {item.episodeNumber}
          </div>
        )}

        {/* Center Play Affordance on Hover/Focus */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 group-focus-visible:opacity-100 group-focus-visible:scale-100 transition-all duration-200 ease-out">
          <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-rose-600 to-amber-500 text-white flex items-center justify-center shadow-[0_10px_30px_rgba(244,63,94,0.55)]">
            <Play className="w-6 h-6 fill-current mr-[-2px]" />
          </div>
        </div>
      </div>

      {/* Card Footer (Clean unboxed metadata with typographic separator) */}
      <div className="p-3 sm:p-3.5 flex flex-col gap-1.5 flex-1 justify-between">
        <h3 className="text-sm sm:text-[15px] font-bold text-white leading-snug line-clamp-2 group-hover:text-amber-300 transition-colors">
          {item.title}
        </h3>
        <div className="flex items-center gap-1.5 text-xs text-zinc-400">
          <span className="truncate">{typeLabel}</span>
          {(item.badge || item.sourceName) && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-rose-400 font-medium truncate">
                {item.badge || item.sourceName}
              </span>
            </>
          )}
        </div>
      </div>
    </button>
  );
}
