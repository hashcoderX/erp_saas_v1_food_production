'use client';

import { useEffect, useRef, type ReactNode } from 'react';

/** How far the heading turns (degrees) and drifts (px) when the mouse is at the edge of the screen. */
const TURN_Y = 12;
const TURN_X = 8;
const DRIFT = 10;

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/**
 * The hero headline. It turns slightly towards the mouse while the mouse moves over the hero section, then
 * eases back to straight when the mouse leaves. Only for a mouse or trackpad, and never for visitors who ask
 * for reduced motion. The values are CSS variables used by .hero-tilt in globals.css.
 */
export default function TiltHeading({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const el = ref.current;
    const area = el?.closest('section');
    if (!el || !area) return;
    const mouse = window.matchMedia('(hover: hover) and (pointer: fine)');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;

    const set = (x: number, y: number) => {
      el.style.setProperty('--tilt-x', `${(-y * TURN_X).toFixed(2)}deg`);
      el.style.setProperty('--tilt-y', `${(x * TURN_Y).toFixed(2)}deg`);
      el.style.setProperty('--tilt-tx', `${(x * DRIFT).toFixed(1)}px`);
      el.style.setProperty('--tilt-ty', `${(y * DRIFT * 0.6).toFixed(1)}px`);
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !mouse.matches || calm.matches) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect();
        // -1 … 1: where the mouse is compared with the middle of the heading, measured against half the screen.
        set(clamp((e.clientX - (r.left + r.width / 2)) / (window.innerWidth / 2)), clamp((e.clientY - (r.top + r.height / 2)) / (window.innerHeight / 2)));
      });
    };
    const onLeave = () => {
      cancelAnimationFrame(frame);
      set(0, 0);
    };

    area.addEventListener('pointermove', onMove);
    area.addEventListener('pointerleave', onLeave);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener('pointermove', onMove);
      area.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  return (
    <h1 ref={ref} className={`hero-tilt ${className}`}>
      {children}
    </h1>
  );
}
