import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface BubbleNavItem {
  id: string;
  label: string;
  href?: string;
  icon?: LucideIcon;
}

interface GlassBubbleTrackProps {
  items: BubbleNavItem[];
  activeId: string;
  locale: string;
  onSelect: (item: BubbleNavItem) => void;
  variant?: 'header' | 'workspace';
}

export function GlassBubbleTrack({
  items,
  activeId,
  locale,
  onSelect,
  variant = 'header',
}: GlassBubbleTrackProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLElement | null>>({});
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [bubbleStyle, setBubbleStyle] = useState<{ left: number; width: number; opacity: number }>({
    left: 0,
    width: 0,
    opacity: 0,
  });

  const targetId = hoveredId ?? activeId;

  const measure = useCallback(() => {
    const container = containerRef.current;
    const targetEl = itemRefs.current[targetId];
    if (!container || !targetEl) {
      setBubbleStyle((prev) => ({ ...prev, opacity: 0 }));
      return;
    }

    const containerRect = container.getBoundingClientRect();
    const elRect = targetEl.getBoundingClientRect();

    setBubbleStyle({
      left: elRect.left - containerRect.left + container.scrollLeft,
      width: elRect.width,
      opacity: 1,
    });
  }, [targetId]);

  useEffect(() => {
    const raf1 = requestAnimationFrame(() => {
      measure();
    });
    const raf2 = setTimeout(() => {
      measure();
    }, 60);

    const observer =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(() => measure())
        : null;
    if (observer && containerRef.current) {
      observer.observe(containerRef.current);
    }

    window.addEventListener('resize', measure);
    return () => {
      cancelAnimationFrame(raf1);
      clearTimeout(raf2);
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [measure, items, locale]);

  const isWorkspace = variant === 'workspace';

  return (
    <div
      ref={containerRef}
      onMouseLeave={() => setHoveredId(null)}
      className={
        isWorkspace
          ? 'relative flex items-center gap-1 p-1.5 rounded-full gl-glass-panel overflow-x-auto max-w-full'
          : 'relative hidden lg:flex items-center gap-1 px-1.5 py-1 rounded-full'
      }
    >
      <div
        aria-hidden="true"
        className={`gl-liquid-bubble pointer-events-none absolute ${
          isWorkspace ? 'top-1.5 bottom-1.5' : 'top-1 bottom-1'
        } left-0`}
        style={{
          width: `${bubbleStyle.width}px`,
          transform: `translate3d(${bubbleStyle.left}px, 0, 0)`,
          opacity: bubbleStyle.opacity,
        }}
      />
      {items.map((item) => {
        const isActive = item.id === targetId;
        const Icon = item.icon;
        const sharedClass = `relative z-10 inline-flex items-center gap-1.5 ${
          isWorkspace ? 'px-4 py-2 text-xs sm:text-[13px]' : 'px-3.5 py-1.5 text-[13px]'
        } font-bold rounded-full whitespace-nowrap shrink-0 transition-colors duration-200 ${
          isActive
            ? 'text-white'
            : 'text-[#334155] hover:text-[#0A192F] dark:text-[#CBD5E1] dark:hover:text-white'
        }`;

        if (item.href && !isWorkspace) {
          return (
            <a
              key={item.id}
              href={item.href}
              ref={(el) => {
                itemRefs.current[item.id] = el;
              }}
              onMouseEnter={() => setHoveredId(item.id)}
              onFocus={() => setHoveredId(item.id)}
              onBlur={() => setHoveredId(null)}
              onClick={() => onSelect(item)}
              className={sharedClass}
            >
              {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
              <span>{item.label}</span>
            </a>
          );
        }

        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === activeId}
            ref={(el) => {
              itemRefs.current[item.id] = el;
            }}
            onMouseEnter={() => setHoveredId(item.id)}
            onFocus={() => setHoveredId(item.id)}
            onBlur={() => setHoveredId(null)}
            onClick={() => onSelect(item)}
            className={sharedClass}
          >
            {Icon && <Icon className="w-3.5 h-3.5 shrink-0" />}
            <span>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}
