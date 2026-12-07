import Link from 'next/link';
import { site } from '@/lib/site';

/**
 * Logo mark and name; the mark turns on hover. `light` is for dark backgrounds (the footer).
 * Replace the "C" circle with the logo file once it is ready.
 */
export default function Brand({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <Link
      href="/"
      className={`group flex shrink-0 items-center gap-2.5 font-extrabold tracking-[-0.03em] transition-[font-size] duration-500 ${light ? 'text-white' : 'text-ink'} ${compact ? 'text-[19px]' : 'text-[21px]'}`}
      aria-label={`${site.name} home`}
    >
      <span
        aria-hidden="true"
        className={`grid place-items-center rounded-full bg-gold text-base text-ink shadow-[inset_0_-2px_0_rgba(0,0,0,0.08)] transition-all duration-500 group-hover:rotate-[-12deg] group-hover:scale-105 ${
          compact ? 'size-8' : 'size-[35px]'
        }`}
      >
        C
      </span>
      {site.name}
    </Link>
  );
}
