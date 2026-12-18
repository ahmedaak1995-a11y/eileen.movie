import {useRef} from 'react';
import {ChevronLeft, ChevronRight} from 'lucide-react';
import type {MediaItem} from '../types.ts';
import {MediaCard} from './MediaCard.tsx';
import {RevealSection} from './RevealSection.tsx';

interface CarouselRowProps {
  title: string;
  subtitle?: string;
  items: MediaItem[];
  onSelect: (item: MediaItem) => void;
  onViewAll?: () => void;
  immediate?: boolean;
}

export function CarouselRow({
  title,
  subtitle,
  items,
  onSelect,
  onViewAll,
  immediate = false,
}: CarouselRowProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  const scrollRow = (dir: 'prev' | 'next') => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = Math.max(320, el.clientWidth * 0.72);
    // In RTL, negative scrollLeft moves toward left (next items in RTL flow)
    const offset = dir === 'next' ? -distance : distance;
    el.scrollBy({left: offset, behavior: 'smooth'});
  };

  if (items.length === 0) return null;

  return (
    <RevealSection immediate={immediate} className="space-y-4">
      <div className="flex items-end justify-between gap-4 px-4 sm:px-6 lg:px-10 2xl:px-14 max-w-[1840px] mx-auto">
        <div>
          <h2 className="text-lg sm:text-2xl 2xl:text-[1.7rem] font-bold text-white tracking-tight">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs sm:text-sm 2xl:text-base text-zinc-400 mt-1">{subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollRow('prev')}
              aria-label="التمرير لليمين"
              className="tv-focusable btn-cinema-glass min-w-[44px] min-h-[44px] rounded-xl bg-[#10121B] border border-white/[0.08] text-zinc-300 hover:text-white hover:border-amber-400/45 flex items-center justify-center cursor-pointer"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => scrollRow('next')}
              aria-label="التمرير لليسار"
              className="tv-focusable btn-cinema-glass min-w-[44px] min-h-[44px] rounded-xl bg-[#10121B] border border-white/[0.08] text-zinc-300 hover:text-white hover:border-amber-400/45 flex items-center justify-center cursor-pointer"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
          </div>

          {onViewAll && (
            <button
              type="button"
              onClick={onViewAll}
              className="tv-focusable btn-cinema-glass min-h-[44px] px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold text-amber-300 hover:text-amber-200 hover:bg-white/5 border border-transparent hover:border-white/10 whitespace-nowrap shrink-0 cursor-pointer"
            >
              عرض الكل
            </button>
          )}
        </div>
      </div>

      <div
        ref={scrollRef}
        className="flex items-stretch gap-3 sm:gap-4 2xl:gap-5 overflow-x-auto no-scrollbar px-4 sm:px-6 lg:px-10 2xl:px-14 pb-2 scroll-smooth snap-x snap-proximity max-w-[1840px] mx-auto"
      >
        {items.slice(0, 18).map((item, idx) => (
          <div
            key={item.id}
            className="snap-start w-[44vw] sm:w-[29vw] md:w-[22vw] lg:w-[17.5vw] xl:w-[14.5vw] 2xl:w-[12.5vw] max-w-[250px] min-w-[148px] shrink-0"
          >
            <MediaCard item={item} onSelect={onSelect} index={idx} />
          </div>
        ))}
      </div>
    </RevealSection>
  );
}
