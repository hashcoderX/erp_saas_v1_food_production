import { Bitcount_Single } from 'next/font/google';
import Button from '@/components/ui/Button';
import Container from '@/components/ui/Container';
import SaaraDemo from '@/components/home/SaaraDemo';
import { saara } from '@/lib/content';
import { primaryAction } from '@/lib/site';

// The same display face the ERP uses for the SaaraAI name (frontend /dashboard/assistant).
const bitcount = Bitcount_Single({ subsets: ['latin'], weight: 'variable', display: 'swap' });

/** Home: SaaraAI, the AI assistant inside Ceylon ERP. Dark, like the assistant's own screen in the ERP. */
export default function Saara() {
  return (
    <section id="saara" className="overflow-hidden bg-[#0a0a0a] py-16 text-neutral-100 sm:py-[90px]">
      <Container className="grid items-center gap-12 lg:grid-cols-[1fr_1.05fr] lg:gap-16">
        <div>
          <p className="text-[11px] font-extrabold tracking-[0.18em] text-emerald-400">{saara.eyebrow}</p>
          <h2 className="mt-3.5 text-[clamp(36px,5vw,58px)] leading-[1.08] font-bold tracking-[-0.05em] text-white">
            {saara.title[0]}
            <br />
            <span className="text-neutral-400">{saara.title[1]}</span>
          </h2>
          <p className="mt-5 max-w-[560px] text-lg text-neutral-400">
            <span className={`${bitcount.className} text-xl text-emerald-400`}>{saara.name}</span> · {saara.intro}
          </p>

          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {saara.modes.map((m) => (
              <li key={m.key} className="rounded-xl border border-[#1f1f1f] bg-[#111111] p-4">
                <p className="text-sm font-semibold text-white">{m.title}</p>
                <p className="mt-1 text-sm text-neutral-400">{m.text}</p>
              </li>
            ))}
          </ul>

          <ul className="mt-6 flex flex-wrap gap-2">
            {saara.points.map((p) => (
              <li key={p} className="flex items-center gap-1.5 rounded-full border border-[#262626] px-3 py-1.5 text-xs text-neutral-300">
                <span aria-hidden="true" className="text-emerald-400">
                  ✓
                </span>
                {p}
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-wrap items-center gap-4">
            <Button href={primaryAction.href}>Try it in your free trial</Button>
          </div>
          <p className="mt-6 max-w-[560px] text-xs leading-relaxed text-neutral-500">{saara.note}</p>
        </div>

        <SaaraDemo name={saara.name} nameClass={bitcount.className} modes={saara.modes} examples={saara.examples} />
      </Container>
    </section>
  );
}
