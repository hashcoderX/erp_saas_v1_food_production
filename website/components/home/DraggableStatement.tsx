'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

type Props = { kind: 'vision' | 'mission'; label: string; text: string; className: string };
type Drag = { id: number; startX: number; startY: number; fromX: number; fromY: number; min: { x: number; y: number }; max: { x: number; y: number } };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Vision or mission card beside the headline. Visitors can drag it anywhere inside the hero section:
 * with a mouse from anywhere on the card, on touch screens by the grip (so swiping the card still scrolls the page),
 * or with the arrow keys once it has focus. Double-click or Home puts it back. The gentle animation pauses while dragging.
 */
export default function DraggableStatement({ kind, label, text, className }: Props) {
  const vision = kind === 'vision';
  const wrapper = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  // The layout changes with the window size, so a card moved for one size is put back when it changes.
  useEffect(() => {
    const reset = () => setPos({ x: 0, y: 0 });
    window.addEventListener('resize', reset);
    return () => window.removeEventListener('resize', reset);
  }, []);

  /** How far the card may move from its place and stay inside the hero section. */
  function limits(current: { x: number; y: number }) {
    const el = wrapper.current;
    const area = el?.closest('section')?.getBoundingClientRect();
    if (!el || !area) return { min: { x: -Infinity, y: -Infinity }, max: { x: Infinity, y: Infinity } };
    const r = el.getBoundingClientRect();
    // Where the card sits when not moved.
    const home = { left: r.left - current.x, top: r.top - current.y, right: r.right - current.x, bottom: r.bottom - current.y };
    return {
      min: { x: area.left - home.left, y: area.top - home.top },
      max: { x: area.right - home.right, y: area.bottom - home.bottom },
    };
  }

  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    // Touch drags only from the grip, so the page can still be scrolled by swiping the card.
    if (e.pointerType === 'touch' && !(e.target as HTMLElement).closest('[data-grip]')) return;
    e.preventDefault(); // no text selection while dragging
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, startX: e.clientX, startY: e.clientY, fromX: pos.x, fromY: pos.y, ...limits(pos) };
    setDragging(true);
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setPos({
      x: clamp(d.fromX + e.clientX - d.startX, d.min.x, d.max.x),
      y: clamp(d.fromY + e.clientY - d.startY, d.min.y, d.max.y),
    });
  }

  function end(e: PointerEvent<HTMLDivElement>) {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    setDragging(false);
  }

  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Home' || e.key === 'Escape') {
      e.preventDefault();
      setPos({ x: 0, y: 0 });
      return;
    }
    const step = e.shiftKey ? 40 : 10;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!delta) return;
    e.preventDefault();
    const { min, max } = limits(pos);
    setPos({ x: clamp(pos.x + delta[0], min.x, max.x), y: clamp(pos.y + delta[1], min.y, max.y) });
  }

  const moved = pos.x !== 0 || pos.y !== 0;

  return (
    <div
      ref={wrapper}
      tabIndex={0}
      role="group"
      aria-roledescription="movable card"
      aria-label={`${label}. Drag, or use the arrow keys, to move it. Press Home to put it back.`}
      title="Drag to move · double-click to put back"
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={() => setPos({ x: 0, y: 0 })}
      onKeyDown={key}
      className={`relative w-full max-w-[340px] rounded-3xl outline-none focus-visible:ring-4 focus-visible:ring-green-soft ${
        dragging ? 'z-30 cursor-grabbing select-none' : moved ? 'z-20 cursor-grab' : 'z-10 cursor-grab'
      } ${className}`}
      style={{ transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`, transition: dragging ? 'none' : 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)' }}
    >
      <div
        className={`statement-card ${vision ? 'statement-vision' : 'statement-mission'} ${dragging ? 'is-dragging' : ''} w-full rounded-3xl border border-line bg-white/90 p-5 text-left shadow-[0_18px_40px_-28px_rgba(23,23,23,0.35)] backdrop-blur-sm transition-shadow sm:p-6`}
        style={{ '--delay': vision ? '650ms' : '800ms' } as React.CSSProperties}
      >
        <span
          data-grip
          aria-hidden="true"
          className="absolute top-3 right-3 grid size-8 touch-none place-items-center rounded-full text-faint transition hover:bg-surface hover:text-muted"
        >
          <svg viewBox="0 0 24 24" className="size-4" fill="currentColor">
            <circle cx="9" cy="6" r="1.6" />
            <circle cx="15" cy="6" r="1.6" />
            <circle cx="9" cy="12" r="1.6" />
            <circle cx="15" cy="12" r="1.6" />
            <circle cx="9" cy="18" r="1.6" />
            <circle cx="15" cy="18" r="1.6" />
          </svg>
        </span>
        <p className="flex items-center gap-2.5 pr-8 text-[11px] font-extrabold tracking-[0.18em] text-gold-ink uppercase">
          <span aria-hidden="true" className={`statement-icon grid size-8 place-items-center rounded-full text-base ${vision ? 'bg-gold-soft' : 'bg-green-soft'}`}>
            {vision ? (
              <svg viewBox="0 0 24 24" className="size-4 text-gold-ink" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="size-4 text-green" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="5" />
                <circle cx="12" cy="12" r="1" />
              </svg>
            )}
          </span>
          {label}
        </p>
        <p className="mt-3 text-[15px] leading-relaxed text-ink">{text}</p>
      </div>
    </div>
  );
}
