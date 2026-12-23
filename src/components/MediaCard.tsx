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
  rank?: number;
  landscape?: boolean;
  filmstripFocus?: boolean;
}

export function MediaCard({
  item,
  onSelect,
  index = 0,
  isWatched = false,
  onToggleWatched,
  compactOverlayTitle = true,
  rank,
  landscape = false,
  filmstripFocus = false,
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
      rx: (0.5 - y) * 5,
      ry: (x - 0.5) * 5,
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
        animationDelay: `${Math.min(index * 28, 260)}ms`,
      }}
      className={`animate-card-drop filmstrip-card-accent group relative flex flex-col text-right rounded-2xl overflow-hidden transition-all duration-200 ease-out w-full ${
        isWatched
          ? 'bg-[#0C1410] border border-emerald-500/45 shadow-[0_12px_28px_-14px_rgba(16,185,129,0.35)]'
          : 'bg-[#100709] border border-red-500/24 hover:border-[#FF2A38]/90 hover:shadow-[0_16px_36px_-10px_rgba(229,9,20,0.58)]'
      }`}
    >
      {/* Signature TV Filmstrip Perforations (appear cleanly on hover / D-Pad focus) */}
      {filmstripFocus && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0.5 inset-x-1 h-1.5 z-20 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200 filmstrip-perforated-edge"
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0.5 inset-x-1 h-1.5 z-20 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-200 filmstrip-perforated-edge"
          />
        </>
      )}

      {/* Clickable Poster + Title Trigger (separate from Watched button to avoid nested buttons) */}
      <button
        type="button"
        onClick={handleMainActivate}
        className="tv-focusable relative flex flex-col text-right w-full cursor-pointer active:scale-[0.98] transition-transform duration-150 focus-visible:outline-none"
      >
        <div
          className={`relative w-full overflow-hidden bg-[#180A0D] ${
            landscape ? 'aspect-[16/10]' : 'aspect-[2/3]'
          }`}
        >
          {item.poster && !imgError ? (
            <img
              src={landscape && item.widePoster ? item.widePoster : item.poster}
              alt={item.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className={`w-full h-full object-cover object-top transition-transform duration-500 ease-out group-hover:scale-105 ${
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
              <span className="text-xs text-center font-medium line-clamp-2 leading-relaxed text-zinc-200">
                {item.title}
              </span>
            </div>
          )}

          {/* Deep Bottom Contrast Scrim */}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050304] via-[#050304]/30 to-transparent opacity-95" />

          {/* Dynamic Crimson Hover Spotlight */}
          <div
            className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
            style={{
              background: `radial-gradient(220px circle at ${tilt.mx}% ${tilt.my}%, rgba(255,30,45,0.24), transparent 72%)`,
            }}
          />

          {/* Top Trending Rank Glass Numeral (1, 2, 3...) */}
          {typeof rank === 'number' && rank > 0 && (
            <span
              aria-hidden="true"
              className="trending-rank-num pointer-events-none select-none absolute top-1.5 right-2.5 text-4xl sm:text-5xl z-10"
            >
              {rank}
            </span>
          )}

          {/* Top Edge Episode Badge */}
          {item.episodeNumber && (
            <div className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-lg bg-black/82 backdrop-blur-md border border-red-500/40 text-[11px] font-bold text-white font-mono-nums shadow">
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
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-tr from-[#B8000B] to-[#FF2434] text-white flex items-center justify-center shadow-[0_0_28px_rgba(255,30,45,0.78)] border border-white/30">
              <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current mr-[-2px]" />
            </div>
          </div>

          {/* Crisp Overlaid Title Inside Poster Bottom (extra padding so Arabic letters never clip) */}
          {compactOverlayTitle && (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 px-2.5 pb-2.5 pt-4 text-center flex flex-col items-center gap-0.5 overflow-visible">
              <span className="text-[10.5px] sm:text-[11px] font-semibold text-[#F5D393] leading-snug drop-shadow">
                {typeLabel}
                {item.episodeNumber ? ` ${item.episodeNumber}` : ''}
              </span>
              <h3 className="text-[13px] sm:text-sm font-bold text-white leading-[1.38] line-clamp-2 pb-0.5 drop-shadow-[0_2px_8px_rgba(0,0,0,0.95)] group-hover:text-[#F5D393] transition-colors">
                {item.title}
              </h3>
            </div>
          )}
        </div>

        {/* Non-overlay fallback footer */}
        {!compactOverlayTitle && (
          <div className="p-3 flex flex-col gap-1 overflow-visible">
            <h3 className="text-sm font-bold text-white leading-[1.38] line-clamp-2 pb-0.5 group-hover:text-[#F5D393] transition-colors">
              {item.title}
            </h3>
            <span className="text-xs text-zinc-400">{typeLabel}</span>
          </div>
        )}
      </button>

      {/* Dedicated Interactive "تمت المشاهدة" Toggle Button */}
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
