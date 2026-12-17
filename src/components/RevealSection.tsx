import {useEffect, useRef, useState, type ReactNode} from 'react';

interface RevealSectionProps {
  children: ReactNode;
  className?: string;
  immediate?: boolean;
}

export function RevealSection({children, className = '', immediate = false}: RevealSectionProps) {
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
      {threshold: 0.08, rootMargin: '0px 0px -40px 0px'},
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [immediate]);

  return (
    <section
      ref={ref}
      className={`transition-all duration-700 ease-out will-change-transform ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-6'
      } ${className}`}
    >
      {children}
    </section>
  );
}
