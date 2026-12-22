import {useRef, useState} from 'react';
import {Check, CheckCircle2, Film, Play, Tv} from 'lucide-react';
import type {MediaItem} from '../types.ts';

interface MediaCardProps {
  item: MediaItem;
  onSelect: (item: MediaItem) => void;
  index?: number;
  isWatched?: boolean;
  onToggleWatched?: (item: MediaItem) => void;
  compactOverlayTitle?: boolean;
}

export function MediaCard({
  item,
  onSelect,
  index = 0,
  isWatched = false,
  onToggleWatched,
  compactOverlayTitle = true,
}: MediaCardProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState({rx: 0, ry: 0, mx: 50, my: 50});
  const [imgError, setImgError] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (typeof window !== 'undefined' && !window.matchMedia('(hover: hover)').matches) {
      return;
    }
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - y) * 6,
      ry: (x - 0.5) * 6,
      mx: x * 100,
      my: y * 100,
    });
  };

  const resetTilt = () => {
    setTilt({rx: 0, ry: 0, mx: 50, my: 50});
  };

  const typeLabel =
    item.type === 'movie' ? 'فيلم' : item.type === 'series' ? 'مسلسل' : 'حلقة';

  const handleMainActivate = () => onSelect(item);

  return (
    <div
      ref={cardRef}
      role="article"
      onMouseMove={handleMouseMove}
      onMouseLeave={resetTilt}
      style={{
        transform: `perspective(800px) rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        animationDelay: `${Math.min(index * 30, 280)}ms`,
      }}
      className={`animate-card-drop card-crimson group relative flex flex-col text-right rounded-2xl overflow-hidden transition-all duration-200 ease-out w-full ${
        isWatched
          ? 'bg-[#0C1410] border border-emerald-500/45 shadow-[0_12px_28px_-14px_rgba(16,185,129,0.35)]'
          : 'bg-[#100709] border border-red-500/22 hover:border-[#FF1E2D]/80 hover:shadow-[0_16px_34px_-12px_rgba(229,9,20,0.48)]'
      }`}
    >
      {/* Clickable Poster + Title Trigger (separate from Watched button to avoid nested buttons) */}
      <button
        type="button"
        onClick={handleMainActivate}
        className="tv-focusable relative flex flex-col text-right w-full cursor-pointer active:scale-[0.98] transition-transform duration-150 focus-visible:outline-none"
      >
        <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#180A0D]">
          {item.poster && !imgError ? (
            <img
              src={item.poster}
              alt={item.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={`w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105 ${
                isWatched ? 'opacity-72 saturate-[0.78]' : ''
              }`}
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-gradient-to-br from-[#2B0C11] via-[#170709] to-[#080304] text-zinc-400">
              {item.type === 'movie' ? (
                <Film className="w-9 h-9 text-red-400/75 mb-2" />
              ) : (
                <Tv className="w-9 h-9 text-red-400/75 mb-2" />
              )}
              <span className="text-xs text-center font-medium line-clamp-2 text-zinc-200">
                {item.title}
              </span>
            </div>
          )}

          {/* Deep Bottom Contrast Scrim matching reference screenshots */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050304] via-[#050304]/28 to-transparent opacity-95" />

          {/* Dynamic Crimson Hover Spotlight */}
          <div
            className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
            style={{
              background: `radial-gradient(220px circle at ${tilt.mx}% ${tilt.my}%, rgba(255,30,45,0.22), transparent 72%)`,
            }}
          />

          {/* Top Edge Episode Badge */}
          {item.episodeNumber && (
            <div className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-lg bg-black/80 backdrop-blur-md border border-red-500/35 text-[11px] font-bold text-white font-mono-nums shadow">
              ح {item.episodeNumber}
            </div>
          )}

          {/* Watched Indicator Checkmark Badge */}
          {isWatched && (
            <div className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-600/95 text-white text-[11px] font-bold shadow-[0_6px_16px_rgba(16,185,129,0.5)]">
              <CheckCircle2 className="w-3 h-3" />
              <span>مشاهدة</span>
            </div>
          )}

          {/* Centered Play Button on Hover/Focus */}
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 transition-all duration-200 ease-out">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-tr from-[#B8000B] to-[#FF2434] text-white flex items-center justify-center shadow-[0_0_28px_rgba(255,30,45,0.72)] border border-white/25">
              <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current mr-[-2px]" />
            </div>
          </div>

          {/* Crisp Overlaid Title Inside Poster Bottom (Matches Reference Screenshots) */}
          {compactOverlayTitle && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 p-2.5 sm:p-3 text-center flex flex-col items-center gap-0.5">
              <span className="text-[11px] font-medium text-red-300/95 drop-shadow">
                {typeLabel}
                {item.episodeNumber ? ` ${item.episodeNumber}` : ''}
              </span>
              <h3 className="text-[13px] sm:text-sm font-bold text-white leading-snug line-clamp-2 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)] group-hover:text-red-200 transition-colors">
                {item.title}
              </h3>
            </div>
          )}
        </div>

        {/* Non-overlay fallback footer if compactOverlayTitle is false */}
        {!compactOverlayTitle && (
          <div className="p-3 flex flex-col gap-1">
            <h3 className="text-sm font-bold text-white leading-snug line-clamp-2 group-hover:text-red-300 transition-colors">
              {item.title}
            </h3>
            <span className="text-xs text-zinc-400">{typeLabel}</span>
          </div>
        )}
      </button>

      {/* Dedicated Interactive "تمت المشاهدة" Toggle Button (Series Detail Episode Cards) */}
      {onToggleWatched && (
        <div className="px-2 pb-2 pt-1.5 bg-[#090405] border-t border-white/[0.06]">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWatched(item);
            }}
            aria-pressed={isWatched}
            aria-label={
              isWatched ? `إلغاء علامة تمت المشاهدة عن ${item.title}` : `تحديد ${item.title} كـ تمت المشاهدة`
            }
            className={`tv-focusable w-full min-h-[36px] px-2.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1.5 transition-all duration-200 active:scale-[0.96] cursor-pointer border ${
              isWatched
                ? 'bg-emerald-600/25 border-emerald-400/60 text-emerald-200 hover:bg-emerald-600/35 shadow-[0_0_16px_-6px_rgba(16,185,129,0.7)]'
                : 'bg-[#19090D] border-red-500/30 text-zinc-200 hover:bg-red-600/25 hover:border-red-400/70 hover:text-white'
            }`}
          >
            <Check
              className={`w-3.5 h-3.5 shrink-0 ${
                isWatched ? 'text-emerald-300 stroke-[3]' : 'text-red-400'
              }`}
            />
            <span className="truncate">{isWatched ? 'تمت المشاهدة' : 'تمت المشاهدة؟'}</span>
          </button>
        </div>
      )}
    </div>
  );
}
