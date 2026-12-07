import { supplierDirectoryEnabled } from './flags';

/** Site-wide settings: name, contact details and navigation. Page text lives in lib/content.ts. */
export const site = {
  name: 'Ceylon ERP',
  tagline: 'Build smarter with AI. Grow stronger.',
  description: 'Ceylon ERP connects food manufacturing, distribution and finance for growing food businesses everywhere.',
  url: 'https://ceylonerp.com',
  company: 'SoftCode LK (Pvt) Ltd',
  phone: '070 293 2000',
  phoneHref: 'tel:+94702932000',
};

export type NavItem = { label: string; href: string; highlight?: boolean }; // highlight: shown with the AI shimmer

export const mainNav: NavItem[] = [
  { label: 'Solutions', href: '/#solutions' },
  { label: 'SaaraAI', href: '/#saara', highlight: true },
  { label: 'Strategy', href: '/#strategy' },
  { label: 'Industries', href: '/#industries' },
  // Shown only while there are customer stories to show (the site layout tells the header).
  { label: 'Customers', href: '/#customers' },
  { label: 'Pricing', href: '/#pricing' },
  { label: 'Learn', href: '/learn' },
  { label: 'About', href: '/about' },
  ...(supplierDirectoryEnabled ? [{ label: 'For suppliers', href: '/suppliers' }] : []),
];

export const primaryAction: NavItem = { label: 'Start free trial', href: '/register' };
export const demoAction: NavItem = { label: 'Book a demo', href: '/#demo' };
