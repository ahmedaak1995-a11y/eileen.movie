import {useEffect, useRef, useState, type ReactNode} from 'react';

interface RevealSectionProps {
  children: ReactNode;
  className?: string;
  immediate?: boolean;
  delayMs?: number;
}

export function RevealSection({
  children,
  className = '',
  immediate = false,
  delayMs = 0,
}: RevealSectionProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(immediate);

  useEffect(() => {
    if (immediate) return;
    const el = ref.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
            break;
          }
        }
      },
      {threshold: 0.06, rootMargin: '0px 0px -30px 0px'},
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [immediate]);

  return (
    <section
      ref={ref}
      style={delayMs > 0 ? {transitionDelay: `${delayMs}ms`} : undefined}
      className={`transition-[opacity,transform,filter] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform ${
        visible
          ? 'opacity-100 translate-y-0 scale-100 blur-0'
          : 'opacity-0 translate-y-8 scale-[0.985] blur-[2px]'
      } ${className}`}
    >
      {children}
    </section>
  );
}
