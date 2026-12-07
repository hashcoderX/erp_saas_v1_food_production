'use client';

import LoadingImage from '@/components/ui/LoadingImage';
import { useRef, useState } from 'react';
import Card, { Inset } from '@/components/ui/Card';
import Section, { Eyebrow, SectionHeading } from '@/components/ui/Section';
import { strategy } from '@/lib/content';

/** Growth stages as tabs (arrow keys move between them), with the selected stage beside them. */
export default function Strategy() {
  const [active, setActive] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const stage = strategy.stages[active];
  const n = strategy.stages.length;

  const onKey = (e: React.KeyboardEvent, i: number) => {
    const forward = e.key === 'ArrowDown' || e.key === 'ArrowRight';
    const back = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
    if (!forward && !back) return;
    e.preventDefault();
    const next = (i + (forward ? 1 : n - 1)) % n;
    setActive(next);
    tabs.current[next]?.focus();
  };

  return (
    <Section id="strategy" tint>
      <SectionHeading eyebrow={strategy.eyebrow} title={<>{strategy.title[0]}<br />{strategy.title[1]}</>} intro={strategy.intro} />
      <div className="mt-10 grid gap-7 text-left md:grid-cols-[1fr_1.2fr]">
        <div role="tablist" aria-label="Business growth stages" aria-orientation="vertical" className="grid gap-2.5">
          {strategy.stages.map((s, i) => (
            <button
              key={s.title}
              ref={(el) => {
                tabs.current[i] = el;
              }}
              role="tab"
              id={`stage-tab-${i}`}
              aria-selected={i === active}
              aria-controls="stage-panel"
              tabIndex={i === active ? 0 : -1}
              onClick={() => setActive(i)}
              onKeyDown={(e) => onKey(e, i)}
              className={`rounded-2xl border p-5 text-left font-bold text-ink transition ${i === active ? 'border-gold bg-gold-soft' : 'border-line bg-white hover:border-faint'}`}
            >
              <span className="mr-4 text-[#9b7513]">0{i + 1}</span>
              {s.title}
            </button>
          ))}
        </div>
        <Card>
          <div role="tabpanel" id="stage-panel" aria-labelledby={`stage-tab-${active}`}>
            <LoadingImage key={stage.image} src={`/assets/${stage.image}-animated.svg`} alt="" width={480} height={190} className="h-[190px] w-full" />
            <Eyebrow className="mt-2">STAGE 0{active + 1}</Eyebrow>
            <h3 className="my-2.5 text-2xl leading-tight font-bold tracking-[-0.03em]">{stage.title}</h3>
            <p className="mb-5 text-muted">{stage.text}</p>
            <Inset>{stage.flow}</Inset>
          </div>
        </Card>
      </div>
    </Section>
  );
}
