import type { ReactNode } from 'react';
import Container from './Container';

/** Small gold label above a heading. */
export function Eyebrow({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <p className={`text-[11px] font-extrabold tracking-[0.18em] text-gold-ink ${className}`}>{children}</p>;
}

/** Section heading block: eyebrow, large heading and an optional intro line, centred. */
export function SectionHeading({ eyebrow, title, intro }: { eyebrow: string; title: ReactNode; intro?: ReactNode }) {
  return (
    <div className="text-center">
      <Eyebrow>{eyebrow}</Eyebrow>
      <h2 className="mx-auto mt-3.5 mb-7 text-[clamp(36px,5vw,60px)] leading-[1.12] font-bold tracking-[-0.055em] text-ink">{title}</h2>
      {intro && <p className="mx-auto max-w-[650px] text-lg text-muted">{intro}</p>}
    </div>
  );
}

/** A page section: generous vertical space, optional tinted background, content at page width. */
export default function Section({ id, tint = false, className = '', children }: { id?: string; tint?: boolean; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={`${tint ? 'bg-surface' : ''} py-16 sm:py-[90px] ${className}`}>
      <Container>{children}</Container>
    </section>
  );
}
