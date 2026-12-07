'use client';

import { useState } from 'react';

type Mode = { key: string; label: string };
type Example = { mode: string; question: string; answer: string[] };

/**
 * A pretend SaaraAI window that plays example questions and answers, one mode after another.
 * The progress bar under it is the timer: when its animation ends the next example starts, so pausing the bar
 * (hover or keyboard focus) pauses the demo, and visitors who ask for reduced motion get no automatic changes.
 * Clicking a mode shows that example straight away.
 */
export default function SaaraDemo({ name, nameClass, modes, examples }: { name: string; nameClass: string; modes: Mode[]; examples: Example[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const example = examples[index];
  const graph = example.mode === 'graph';

  return (
    <div
      className="relative"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div aria-hidden="true" className="absolute -inset-6 -z-10 rounded-[2.5rem] bg-[radial-gradient(closest-side,rgba(52,211,153,0.18),transparent)] blur-2xl" />
      <div role="region" aria-label={`${name} example`} className="overflow-hidden rounded-2xl border border-[#262626] bg-[#111111] shadow-[0_40px_80px_-40px_rgba(0,0,0,0.8)]">
        {/* Window bar */}
        <div className="flex items-center gap-3 border-b border-[#1f1f1f] px-4 py-3">
          <span aria-hidden="true" className="flex gap-1.5">
            <span className="size-2.5 rounded-full bg-[#3a3a3a]" />
            <span className="size-2.5 rounded-full bg-[#3a3a3a]" />
            <span className="size-2.5 rounded-full bg-[#3a3a3a]" />
          </span>
          <span className="text-sm text-neutral-400">
            Work with <span className={`${nameClass} text-base text-emerald-400`}>{name}</span>
          </span>
        </div>

        <div className="p-4 sm:p-5">
          {/* Modes */}
          <div role="tablist" aria-label="Assistant modes" className="flex flex-wrap gap-1 rounded-lg border border-[#262626] bg-[#0a0a0a] p-0.5">
            {modes.map((m) => {
              const i = examples.findIndex((e) => e.mode === m.key);
              const active = example.mode === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  disabled={i < 0}
                  onClick={() => setIndex(i)}
                  className={`flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 ${
                    active ? 'bg-[#262626] text-white' : 'text-neutral-400 hover:text-neutral-200'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>

          {/* Question */}
          <div key={`q${index}`} className="saara-line mt-4 rounded-lg border border-[#262626] bg-[#0a0a0a] px-3.5 py-3 text-sm text-neutral-200">
            {example.question}
            <span aria-hidden="true" className="saara-caret ml-0.5 inline-block h-4 w-px translate-y-0.5 bg-emerald-400" />
          </div>

          {/* Answer */}
          <div key={`a${index}`} className="mt-4 min-h-[200px] border-t border-[#1f1f1f] pt-4">
            <p className="saara-line flex items-center gap-2 text-sm font-semibold text-white" style={{ '--d': '250ms' } as React.CSSProperties}>
              <span aria-hidden="true" className="size-1.5 rounded-full bg-emerald-400" />
              {graph ? 'Process flow' : example.mode === 'document' ? 'Document draft' : example.mode === 'details' ? 'Key details' : 'Answer'}
            </p>
            {graph ? (
              <div className="mt-3 grid gap-2">
                {example.answer.map((line, i) => (
                  <p key={line} className="saara-line flex flex-wrap items-center gap-1.5 text-xs" style={{ '--d': `${450 + i * 220}ms` } as React.CSSProperties}>
                    {line.split('→').map((step, j, all) => (
                      <span key={step} className="flex items-center gap-1.5">
                        <span className="rounded-md border border-[#2f2f2f] bg-[#0a0a0a] px-2.5 py-1 text-neutral-200">{step.trim()}</span>
                        {j < all.length - 1 && <span className="text-emerald-400">→</span>}
                      </span>
                    ))}
                  </p>
                ))}
              </div>
            ) : (
              <ul className={`mt-2.5 grid gap-1.5 text-sm leading-relaxed text-neutral-300 ${example.mode === 'document' ? 'rounded-lg bg-[#0a0a0a] p-3.5' : ''}`}>
                {example.answer.map((line, i) => (
                  <li key={line} className="saara-line flex gap-2" style={{ '--d': `${450 + i * 220}ms` } as React.CSSProperties}>
                    {example.mode !== 'document' && <span aria-hidden="true" className="mt-2 size-1 shrink-0 rounded-full bg-neutral-500" />}
                    {line}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Timer for the next example */}
        <div className="h-0.5 bg-[#1f1f1f]">
          <div
            key={`p${index}`}
            className={`saara-progress h-full bg-emerald-400/70 ${paused ? 'is-paused' : ''}`}
            onAnimationEnd={() => setIndex((i) => (i + 1) % examples.length)}
          />
        </div>
      </div>
    </div>
  );
}
