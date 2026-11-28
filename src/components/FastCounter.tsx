import { useEffect, useState } from 'react';

interface FastCounterProps {
  target: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
  useGrouping?: boolean;
}

export function FastCounter({
  target,
  prefix = '',
  suffix = '',
  durationMs = 800,
  useGrouping = true,
}: FastCounterProps) {
  const [display, setDisplay] = useState(target);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced || target === 0) {
      setDisplay(target);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = Math.max(0, now - start);
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplay(Math.round(target * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, durationMs]);

  return (
    <span className="font-mono tabular-nums">
      {prefix}
      {display.toLocaleString('en-US', { useGrouping })}
      {suffix}
    </span>
  );
}
