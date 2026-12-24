'use client';

import { useEffect, useState, type RefObject } from 'react';

/**
 * On a phone, the plate cost sits under every ingredient, a long scroll down. This slim bar pins the
 * live numbers to the top of the screen while you work on the lines, and steps aside once the full
 * price panel is on screen. Tap it to jump there. Hidden on wider screens.
 */
export default function CostBar({ panel, items }: { panel: RefObject<HTMLElement | null>; items: { label: string; value: string; testId: string; tone?: 'good' | 'bad' }[] }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const el = panel.current;
    if (!el) return;
    let panelOnScreen = true;
    const update = () => {
      const below = el.getBoundingClientRect().top > window.innerHeight;
      setShow(!panelOnScreen && below && window.scrollY > 240);
    };
    const observer = new IntersectionObserver(([entry]) => {
      panelOnScreen = entry.isIntersecting;
      update();
    });
    observer.observe(el);
    window.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', update);
    };
  }, [panel]);

  if (!show) return null;
  return (
    <button
      type="button"
      onClick={() => panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
      className="fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-3 border-b border-line bg-ink/95 px-4 py-2 text-left backdrop-blur sm:hidden"
      aria-label="Jump to the price check"
      data-testid="cost-bar"
    >
      {items.map((i) => (
        <span key={i.testId} className="flex flex-col">
          <span className="text-[10px] uppercase tracking-wider text-muted">{i.label}</span>
          <span className={'text-base font-semibold tabular-nums ' + (i.tone === 'good' ? 'text-good' : i.tone === 'bad' ? 'text-bad' : 'text-cream')} data-testid={i.testId}>
            {i.value}
          </span>
        </span>
      ))}
    </button>
  );
}
