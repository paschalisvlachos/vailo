import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

type Props = {
  title: string;
  count: number;
  children: ReactNode;
};

export default function GuestAskVailoCarousel({ title, count, children }: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const strideFor = (el: HTMLDivElement) => {
    const first = el.children[0] as HTMLElement | undefined;
    if (!first) return 0;
    const gap = parseFloat(getComputedStyle(el).columnGap || getComputedStyle(el).gap || '0') || 0;
    return first.offsetWidth + gap;
  };

  const updateActiveIndex = useCallback(() => {
    const el = scrollRef.current;
    if (!el || count === 0) return;
    const stride = strideFor(el);
    if (stride <= 0) return;
    const index = Math.round(el.scrollLeft / stride);
    setActiveIndex(Math.min(Math.max(index, 0), count - 1));
  }, [count]);

  useEffect(() => {
    setActiveIndex(0);
    scrollRef.current?.scrollTo({ left: 0 });
  }, [title, count]);

  const scrollToIndex = (index: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const stride = strideFor(el);
    el.scrollTo({ left: index * stride, behavior: 'smooth' });
    setActiveIndex(index);
  };

  return (
    <section className="min-w-0 max-w-full">
      {title ? (
        <h4 className="mb-2 text-[15px] font-semibold tracking-tight text-[#0A2F32]">{title}</h4>
      ) : null}
      <div
        ref={scrollRef}
        onScroll={updateActiveIndex}
        className="flex gap-3 overflow-x-auto pb-1 snap-x snap-mandatory [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </div>
      {count > 1 ? (
        <div className="mt-3 flex items-center justify-center gap-1.5">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={`${title}-dot-${i}`}
              type="button"
              aria-label={`View ${i + 1} of ${count}`}
              aria-current={i === activeIndex ? 'true' : undefined}
              onClick={() => scrollToIndex(i)}
              className={`rounded-full transition-all duration-300 ${
                i === activeIndex
                  ? 'h-2 w-2 bg-[#C5A059] scale-110'
                  : 'h-1.5 w-1.5 bg-[#0A2F32]/20 hover:bg-[#0A2F32]/35'
              }`}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
