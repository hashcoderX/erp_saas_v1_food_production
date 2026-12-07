import Link from 'next/link';
import type { ReactNode } from 'react';

type Variant = 'primary' | 'outline' | 'dark';
type Size = 'md' | 'sm';

const base = 'inline-flex items-center justify-center gap-1.5 rounded-full border font-bold transition hover:-translate-y-0.5';
const variants: Record<Variant, string> = {
  primary: 'border-gold bg-gold text-ink hover:bg-gold-hover',
  outline: 'border-line bg-white text-ink hover:border-faint',
  dark: 'border-ink bg-ink text-white hover:bg-[#2f3331]',
};
const sizes: Record<Size, string> = {
  md: 'px-6 py-3',
  sm: 'px-4 py-2 text-sm',
};

/** Pill button from the design. Renders a link when href is given. */
export default function Button({ href, variant = 'primary', size = 'md', className = '', children, onClick, type = 'button' }: {
  href?: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
  onClick?: () => void;
  type?: 'button' | 'submit';
}) {
  const cls = `${base} ${variants[variant]} ${sizes[size]} ${className}`;
  if (href) {
    const external = /^(https?:|tel:|mailto:)/.test(href);
    return external ? (
      <a href={href} className={cls} onClick={onClick}>
        {children}
      </a>
    ) : (
      <Link href={href} className={cls} onClick={onClick}>
        {children}
      </Link>
    );
  }
  return (
    <button type={type} onClick={onClick} className={cls}>
      {children}
    </button>
  );
}
