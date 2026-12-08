import Image from 'next/image';
import Link from 'next/link';
import { site } from '@/lib/site';

/**
 * The Ceylon ERP logo (public/assets/logo.png, trimmed from "CeylonERP Growth Logo.png"), linking home.
 * `compact` is the smaller size once the header has scrolled; `light` is for dark backgrounds (the footer),
 * where the logo sits on a white badge so its dark lettering and factory stay readable.
 */
export default function Brand({ compact = false, light = false }: { compact?: boolean; light?: boolean }) {
  return (
    <Link
      href="/"
      aria-label={`${site.name} home`}
      className={`group inline-flex shrink-0 items-center transition-transform duration-500 hover:scale-[1.03] ${light ? 'rounded-2xl bg-white px-3.5 py-2' : ''}`}
    >
      <Image
        src="/assets/logo.png"
        alt={site.name}
        width={562}
        height={160}
        priority={!light}
        className={`w-auto transition-[height] duration-500 ${compact ? 'h-9' : 'h-11'}`}
      />
    </Link>
  );
}
