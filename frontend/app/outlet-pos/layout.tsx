import type { Metadata } from 'next';
import { Martian_Mono, Schibsted_Grotesk } from 'next/font/google';
import './pos.css';
import './sale.css';

// The outlet POS has its own look, separate from the ERP: Schibsted Grotesk for text, Martian Mono for labels.
const grotesk = Schibsted_Grotesk({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--pos-font-text',
});

const mono = Martian_Mono({
  subsets: ['latin'],
  weight: ['400', '500'],
  display: 'swap',
  variable: '--pos-font-mono',
});

export const metadata: Metadata = {
  title: 'Outlet POS',
  description: 'Point of sale for Ceylon ERP outlets',
};

export default function OutletPosLayout({ children }: { children: React.ReactNode }) {
  return <div className={`pos-root ${grotesk.variable} ${mono.variable}`}>{children}</div>;
}
