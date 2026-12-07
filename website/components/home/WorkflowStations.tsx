'use client';

import { useRef, useState, type KeyboardEvent } from 'react';

type Station = { title: string; text: string; who: string; summary: string; does: string[]; check: string };
type Labels = { who: string; does: string; check: string };

const two = (n: number) => String(n).padStart(2, '0');

/**
 * The seven stations as tabs joined by a line that fills up to the chosen one, with a panel that explains it:
 * who does it, what happens, what Ceylon ERP does and the check that stops mistakes.
 * It moves to the next station by itself (the bar under the panel is the timer) until the visitor chooses one;
 * hovering pauses it, and visitors who ask for reduced motion get no automatic changes.
 */
export default function WorkflowStations({ stations, labels }: { stations: Station[]; labels: Labels }) {
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const s = stations[active];
  const last = stations.length - 1;

  function choose(i: number, focus = false) {
    const next = (i + stations.length) % stations.length;
    setActive(next);
    setAuto(false);
    if (focus) tabs.current[next]?.focus();
  }

  function keyDown(e: KeyboardEvent<HTMLButtonElement>) {
    const moves: Record<string, number> = { ArrowRight: active + 1, ArrowDown: active + 1, ArrowLeft: active - 1, ArrowUp: active - 1, Home: 0, End: last };
    if (e.key in moves) {
      e.preventDefault();
      choose(moves[e.key], true);
    }
  }

  return (
    <div onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      {/* Stations */}
      <div className="relative my-10">
        {/* The line joining the stations, filled up to the chosen one (wide screens). */}
        <div aria-hidden="true" className="absolute top-[34px] right-[calc(100%/14)] left-[calc(100%/14)] hidden h-0.5 rounded-full bg-line lg:block">
          <div className="h-full rounded-full bg-gold transition-[width] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]" style={{ width: `${(active / last) * 100}%` }} />
        </div>

        <div role="tablist" aria-label="Workflow stations" className="relative grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-7 lg:gap-0">
          {stations.map((st, i) => {
            const on = i === active;
            const done = i < active;
            return (
              <button
                key={st.title}
                ref={(el) => {
                  tabs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`station-tab-${i}`}
                aria-selected={on}
                aria-controls="station-panel"
                tabIndex={on ? 0 : -1}
                onClick={() => choose(i)}
                onKeyDown={keyDown}
                className={`group rounded-2xl px-1 py-3 text-center transition ${on ? 'bg-white shadow-[0_14px_30px_-20px_rgba(32,35,34,0.35)]' : 'hover:bg-white/60'}`}
              >
                <b
                  className={`mx-auto mb-3 grid h-11 w-11 place-items-center rounded-full border text-sm transition-all duration-300 ${
                    on ? 'scale-110 border-gold bg-gold text-ink shadow-[0_0_0_6px_rgba(245,181,37,0.18)]' : done ? 'border-gold bg-gold-ring text-ink' : 'border-line bg-white text-muted group-hover:border-gold'
                  }`}
                >
                  {two(i + 1)}
                </b>
                <strong className={`block ${on ? 'text-ink' : 'text-ink/80'}`}>{st.title}</strong>
                <span className="text-xs text-muted">{st.text}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* The chosen station, explained */}
      <div id="station-panel" role="tabpanel" aria-labelledby={`station-tab-${active}`} className="overflow-hidden rounded-3xl border border-line bg-white text-left">
        <div key={active} className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_1.25fr_1fr] lg:gap-10">
          <div className="saara-line">
            <p className="text-xs font-extrabold tracking-[0.16em] text-gold-ink">
              STATION {two(active + 1)} OF {two(stations.length)}
            </p>
            <h3 className="mt-2 text-3xl font-bold tracking-[-0.04em] text-ink">{s.title}</h3>
            <p className="mt-2 text-muted">{s.summary}</p>
            <p className="mt-4 inline-flex flex-wrap items-center gap-2 rounded-full bg-surface px-3 py-1.5 text-sm">
              <span className="text-muted">{labels.who}:</span>
              <strong className="text-ink">{s.who}</strong>
            </p>
          </div>

          <div className="saara-line" style={{ '--d': '120ms' } as React.CSSProperties}>
            <p className="text-sm font-bold text-ink">{labels.does}</p>
            <ul className="mt-3 grid gap-2.5">
              {s.does.map((d) => (
                <li key={d} className="flex gap-2.5 text-[15px] text-muted">
                  <span aria-hidden="true" className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-green-soft text-[11px] font-bold text-green">
                    ✓
                  </span>
                  {d}
                </li>
              ))}
            </ul>
          </div>

          <div className="saara-line flex flex-col" style={{ '--d': '240ms' } as React.CSSProperties}>
            <div className="rounded-2xl bg-gold-soft p-5">
              <p className="flex items-center gap-2 text-sm font-bold text-gold-ink">
                <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3Z" />
                  <path d="M9 12l2 2 4-4" />
                </svg>
                {labels.check}
              </p>
              <p className="mt-2 text-[15px] text-ink">{s.check}</p>
            </div>
            <div className="mt-auto flex items-center justify-end gap-2 pt-5">
              <button type="button" onClick={() => choose(active - 1)} aria-label="Previous station" className="grid size-10 place-items-center rounded-full border border-line text-ink transition hover:border-faint">
                ←
              </button>
              <button
                type="button"
                onClick={() => choose(active + 1)}
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-bold text-white transition hover:bg-[#2f3331]"
              >
                {active === last ? 'Back to the start' : `Next: ${stations[active + 1].title}`} <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </div>

        {/* Timer for the next station while it plays by itself */}
        {auto && (
          <div className="h-1 bg-surface">
            <div key={`p${active}`} className={`workflow-progress h-full bg-gold ${paused ? 'is-paused' : ''}`} onAnimationEnd={() => setActive((i) => (i + 1) % stations.length)} />
          </div>
        )}
      </div>
    </div>
  );
}
