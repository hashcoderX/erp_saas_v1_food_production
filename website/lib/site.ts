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

/**
 * The business details PayHere requires on the website (registered name, phone, email, postal address), shown in
 * the footer and on the legal pages. FILL IN `email` and `address` before applying to PayHere: placeholders are
 * shown highlighted on the site until then.
 */
export const business = {
  registeredName: 'SoftCode LK (Pvt) Ltd',
  tradingName: 'Ceylon ERP',
  phone: '070 293 2000',
  phoneHref: 'tel:+94702932000',
  email: '[business email]', // e.g. info@ceylonerp.com
  address: '[postal address of the business]', // e.g. No. 12, Main Street, Kurunegala, Sri Lanka
  country: 'Sri Lanka',
};

/** True while a business detail is still a placeholder (shown highlighted so it isn't missed). */
export const isPlaceholder = (value: string) => value.startsWith('[');

/** The policy pages PayHere requires, linked from the footer on every page and from sign-up. */
export const legalPages = {
  terms: { label: 'Terms & Conditions', href: '/terms' },
  refund: { label: 'Refund Policy', href: '/refund-policy' },
  privacy: { label: 'Privacy Policy', href: '/privacy-policy' },
} as const;

/** When the policies last changed (shown on each page). */
export const legalUpdated = '8 December 2026';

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

/**
 * Brochures clients can preview and download (files in public/assets). Update `size` if a file is replaced.
 * `labels` are the link texts: the hero under the main buttons, the demo section and the footer.
 */
export type BrochureFile = {
  id: string;
  title: string;
  href: string;
  fileName: string;
  size: string;
  labels: { hero: string; cta: string; footer: string };
};

export const brochures: BrochureFile[] = [
  {
    id: 'erp',
    title: 'Ceylon ERP brochure',
    href: '/assets/Ceylon-ERP-Brochure.pdf',
    fileName: 'Ceylon-ERP-Brochure.pdf',
    size: 'PDF, 5.3 MB',
    labels: { hero: 'View the Ceylon ERP brochure', cta: 'View ERP brochure', footer: 'View our brochure' },
  },
  {
    id: 'outlet-pos',
    title: 'Outlet POS brochure',
    href: '/assets/Ceylon-ERP-Outlet-POS.pdf',
    fileName: 'Ceylon-ERP-Outlet-POS.pdf',
    size: 'PDF, 1.1 MB',
    labels: { hero: 'Outlet POS brochure', cta: 'View Outlet POS brochure', footer: 'Outlet POS brochure' },
  },
];

export const primaryAction: NavItem = { label: 'Start free trial', href: '/register' };
export const demoAction: NavItem = { label: 'Book a demo', href: '/#demo' };
