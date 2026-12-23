import {useRef, type ReactNode} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {MediaItem} from '../types.ts';
import {MediaCard} from './MediaCard.tsx';
import {RevealSection} from './RevealSection.tsx';

interface CarouselRowProps {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  items: MediaItem[];
  onSelect: (item: MediaItem) => void;
  onViewAll?: () => void;
  viewAllLabel?: string;
  immediate?: boolean;
  watchedSet?: Set<string>;
  onToggleWatched?: (item: MediaItem) => void;
  filmstripBand?: boolean;
  ranked?: boolean;
  landscape?: boolean;
  filmstripFocus?: boolean;
}

export function CarouselRow({
  title,
  subtitle,
  icon,
  items,
  onSelect,
  onViewAll,
  viewAllLabel = 'مشاهدة الكل',
  immediate = false,
  watchedSet,
  onToggleWatched,
  filmstripBand = false,
  ranked = false,
  landscape = false,
  filmstripFocus = true,
}: CarouselRowProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollRow = (dir: 'prev' | 'next') => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.72);
    const offset = dir === 'next' ? -distance : distance;
    el.scrollBy({left: offset, behavior: 'smooth'});
  };

  if (items.length === 0) return null;

  const track = (
    <div
      ref={scrollRef}
      data-tv-row="true"
      className="flex items-stretch gap-3 sm:gap-3.5 lg:gap-4 overflow-x-auto no-scrollbar px-4 sm:px-6 lg:px-8 pb-2 scroll-smooth snap-x snap-proximity max-w-[1880px] mx-auto"
    >
      {items.slice(0, ranked ? 10 : 18).map((item, idx) => (
        <div
          key={item.id}
          className={
            landscape
              ? 'snap-start w-[62vw] sm:w-[40vw] md:w-[30vw] lg:w-[23vw] xl:w-[19vw] max-w-[300px] min-w-[205px] shrink-0'
              : 'snap-start w-[40vw] sm:w-[27vw] md:w-[21vw] lg:w-[16vw] xl:w-[13.5vw] 2xl:w-[11.8vw] max-w-[235px] min-w-[140px] shrink-0'
          }
        >
          <MediaCard
            item={item}
            onSelect={onSelect}
            index={idx}
            isWatched={watchedSet?.has(item.url)}
            onToggleWatched={onToggleWatched}
            rank={ranked ? idx + 1 : undefined}
            landscape={landscape}
            filmstripFocus={filmstripFocus}
          />
        </div>
      ))}
    </div>
  );

  return (
    <RevealSection immediate={immediate} className="space-y-3 sm:space-y-4">
      <div className="flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 max-w-[1880px] mx-auto">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            aria-hidden="true"
            className="h-6 sm:h-7 w-[3px] rounded-full bg-gradient-to-b from-[#FF2A38] via-[#E50914] to-[#99000A] shadow-[0_0_12px_rgba(255,30,45,0.85)] shrink-0"
          />
          {icon && <span className="text-[#FF2A38] shrink-0 flex items-center">{icon}</span>}
          <div className="min-w-0 overflow-visible">
            <h2 className="text-base sm:text-xl lg:text-2xl font-bold text-white leading-[1.35] tracking-tight truncate pb-0.5">
              {title}
            </h2>
            {subtitle && (
              <p className="hidden sm:block text-xs text-zinc-400 leading-relaxed mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className="tv-focusable btn-crimson-primary inline-flex items-center gap-1 min-h-[34px] sm:min-h-[38px] px-3.5 sm:px-4 py-1.5 rounded-full bg-gradient-to-l from-[#E50914] to-[#A0000A] border border-red-400/40 text-xs sm:text-[13px] font-bold text-white shadow-[0_6px_18px_-4px_rgba(229,9,20,0.68)] whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="sm:hidden">المزيد</span>
              <span className="hidden sm:inline">{viewAllLabel}</span>
              <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          )}

          <div className="hidden lg:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollRow('prev')}
              aria-label="التمرير لليمين"
              className="tv-focusable w-9 h-9 rounded-full bg-[#130709] border border-red-500/28 text-zinc-200 hover:text-white hover:border-red-400 hover:bg-red-600/20 flex items-center justify-center cursor-pointer transition-all"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollRow('next')}
              aria-label="التمرير لليسار"
              className="tv-focusable w-9 h-9 rounded-full bg-[#130709] border border-red-500/28 text-zinc-200 hover:text-white hover:border-red-400 hover:bg-red-600/20 flex items-center justify-center cursor-pointer transition-all"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {filmstripBand ? (
        <div className="filmstrip-band">{track}</div>
      ) : (
        track
      )}
    </RevealSection>
  );
}
