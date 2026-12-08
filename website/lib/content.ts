/**
 * Home page text, from the supplied design. Change wording here; the layout components only display it.
 * Illustrations live in public/assets/ under the names used below.
 */

import { formatInterval, type SignupPlan } from './platform';

/**
 * The sign-up plan shown on the register pages ONLY when the backend can't be reached. Normally the price
 * comes live from the default plan in the platform admin (Plans & features), via fetchSignupPlan().
 */
export const plan: SignupPlan = { name: 'Premium', amount: 100, currency: 'USD', everyDays: 30, trialDays: 7 };

/** The register page's price wording for a plan: "USD 100 a month", "USD 25 every 14 days". */
export function planWording(p: SignupPlan) {
  const price = `${p.currency} ${Number.isInteger(p.amount) ? p.amount : p.amount.toFixed(2)}`;
  const every = formatInterval(p.everyDays);
  return {
    eyebrow: `${p.trialDays}-DAY FREE TRIAL · THEN ${price} ${every}`.toUpperCase(),
    benefit: {
      title: `Free for ${p.trialDays} days, then ${price} ${every}`,
      text: `Nothing is charged today. After ${p.trialDays} days your card is charged ${p.currency} ${p.amount.toFixed(2)} every ${p.everyDays} days.`,
    },
  };
}

export const hero = {
  eyebrow: 'BUILT IN SRI LANKA · BUILT FOR THE WORLD',
  titleLines: ['Build smarter with', 'Grow'],
  titleAi: 'AI', // shown after the first line, with its own shimmer and sparkle (.hero-ai in globals.css)
  titleAccent: 'stronger.',
  intro: 'Connect your factory, people, sales and finances in one system, with the SaaraAI assistant built in. Turn everyday operations into a clear strategy for your next stage of growth.',
  primary: { label: 'Start free trial ↗', href: '/register' },
  secondary: { label: 'Explore ERP', href: '/#solutions' },
  // For businesses outside food (garments, pharmacy…): /custom-erp.
  custom: { label: 'Custom ERP for your industry', href: '/custom-erp' },
  // The growth roadmap shown under the headline (components/home/Hero.tsx). Tablets and computers show the picture;
  // phones show the same stages as a list (components/home/RoadmapList.tsx), as the picture's text is too small there.
  roadmap: {
    src: '/assets/erp-business-growth-roadmap.svg',
    alt: 'Growth roadmap: Ceylon ERP supports five stages, from small business, growing, established and multi-branch business to corporate enterprise',
    width: 1440,
    height: 650,
    eyebrow: 'CEYLON ERP · GROWTH ROADMAP',
    title: 'From small business to corporate scale.',
    text: 'One connected system. Every stage of your business journey.',
    stages: [
      { name: 'Small business', goal: 'Start with control', points: ['Sales & invoicing', 'Stock & expenses'] },
      { name: 'Growing business', goal: 'Organize operations', points: ['Purchasing & inventory', 'Customer management'] },
      { name: 'Established business', goal: 'Connect departments', points: ['Production & costing', 'HRM & accounting'] },
      { name: 'Multi-branch business', goal: 'Scale with confidence', points: ['Branch management', 'Approvals & reporting'] },
      { name: 'Corporate enterprise', goal: 'Lead with insight', points: ['Financial oversight', 'KPIs & strategic planning'] },
    ],
    footer: 'One ERP · Connected data · Better decisions · Scalable operations',
  },
  strip: ['One connected business', 'From purchase to payment', 'Built for food manufacturers'],
  // Shown either side of the headline on wide screens, side by side under the buttons on smaller ones.
  vision: {
    label: 'Our vision',
    text: 'A world where every food business, from the neighbourhood bakery to the global brand, runs on clear numbers and grows with confidence.',
  },
  mission: {
    label: 'Our mission',
    text: 'To give food makers everywhere one simple system that connects their factory, stock, sales, people and money, built around how real food businesses work.',
  },
};

export const solutions = {
  eyebrow: 'YOUR BUSINESS, CONNECTED',
  title: ['Everything you need to run', 'your business.'],
  tiles: [
    {
      key: 'production',
      title: 'Production & inventory',
      text: 'Plan recipes, check materials, track batches and control stock.',
      image: { src: '/assets/factory-animated.svg', alt: 'Factory and production line' },
      fact: { label: 'Batch planning', value: 'Materials → Production → QC' },
      layout: 'tall' as const,
    },
    { key: 'sales', title: 'Sales & distribution', text: 'Connect vehicle loads, routes, invoices and outlet POS.', image: { src: '/assets/sales-animated.svg', alt: 'Delivery truck and retail outlet' } },
    { key: 'finance', title: 'Finance & control', text: 'Track cash handovers, approvals, cheques and balances.', image: { src: '/assets/finance-animated.svg', alt: 'Financial chart and cash records' } },
    {
      key: 'people',
      title: 'People & branches',
      text: 'Manage attendance, rotating shifts, payroll and branch-level balances.',
      chips: ['Biometric attendance', 'Payroll', 'Multi-branch', 'Print documents'],
      layout: 'wide' as const,
    },
  ],
};

export const strategy = {
  eyebrow: 'FROM IDEA TO ENTERPRISE',
  title: ['Build a business.', 'Not just a system.'],
  intro: 'ERP connects your daily work. Strategy turns that information into better decisions.',
  stages: [
    { title: 'Plan your business', text: 'Set goals, forecast demand and estimate costs before committing resources.', flow: 'Define targets → Build a budget → Review results', image: 'finance' },
    { title: 'Build your operations', text: 'Connect suppliers, stock, recipes and production. Reduce waste and make responsibilities clear.', flow: 'Purchase → Produce → Quality control', image: 'factory' },
    { title: 'Grow your sales', text: 'Track routes, outlets, invoices and collections to understand where demand comes from.', flow: 'Customers → Distribution → Collections', image: 'sales' },
    { title: 'Control your finances', text: 'Monitor cash, approvals and liabilities. Use verified accounting reports to assess profitability.', flow: 'Cash control → Reconciliation → Review', image: 'finance' },
    { title: 'Scale your business', text: 'Use performance data to choose products, routes and branches worth expanding.', flow: 'Measure → Improve → Expand', image: 'business' },
  ],
};

/* The factory workflow on the home page. Station details are written from docs/ceylon-erp-project-report.md
   (sections 4 and 5), in plain words. */
export const workflow = {
  eyebrow: 'THE FACTORY WORKFLOW',
  title: 'Seven stations. One record.',
  intro:
    'From buying flour to banking the day’s cash, every step of your business happens in one system. Each step is entered once, by the person who does it, and everyone else sees it straight away. Choose a station to see how it works.',
  labels: { who: 'Who does it', does: 'What Ceylon ERP does for you', check: 'The check that stops mistakes' },
  stations: [
    {
      title: 'Buy',
      text: 'Purchase orders',
      who: 'Buyer or purchasing officer',
      summary: 'You order ingredients and packing materials from your suppliers.',
      does: [
        'Keeps your supplier list, with what you ordered, received and still owe each one.',
        'Makes purchase orders fast: type to find an item, or add a new one on the spot.',
        'Prints orders on A4, A5, Letter or dot-matrix paper.',
      ],
      check: 'Suppliers marked inactive cannot get new orders, and lines already delivered cannot be changed.',
    },
    {
      title: 'Store',
      text: 'GRN & expiry',
      who: 'Store keeper',
      summary: 'Goods arrive. You check them and record what came in, on a goods received note (GRN).',
      does: [
        'Records the quantity received, accepted and rejected, with prices and expiry dates.',
        'Notes the quality of each delivery.',
        'Records what you owe the supplier as soon as the goods are accepted.',
      ],
      check: 'Stock goes up only when the store keeper accepts the delivery. A bad delivery can be sent back, and accepted amounts are locked.',
    },
    {
      title: 'Produce',
      text: 'Recipes & runs',
      who: 'Production manager',
      summary: 'You turn ingredients into products, batch by batch, using your recipes.',
      does: [
        'Saves each recipe: what goes into one batch, with versions when it changes.',
        'Works out the materials for any quantity and checks you have enough in stock.',
        'Plans production by day, shift and priority, then records what each run used and made.',
        'Shows the real cost of every batch.',
      ],
      check: 'Recipes already used are kept, never deleted, and a plan cannot be deleted once production has started on it.',
    },
    {
      title: 'Pack',
      text: 'QC & labels',
      who: 'Quality and packing team',
      summary: 'You check quality and pack products ready for sale.',
      does: [
        'Records quality checks for each batch.',
        'Records packing batches and the packing materials used.',
        'Prints barcode and QR labels.',
        'Shows waste and scrap, so you can set targets to reduce them.',
      ],
      check: 'Every packed batch traces back to its production run and quality check.',
    },
    {
      title: 'Load',
      text: 'Vehicles & routes',
      who: 'Distribution team and drivers',
      summary: 'You load vehicles and send them out on their delivery routes.',
      does: [
        'Keeps your customers, routes, vehicles and drivers.',
        'Records what goes on each vehicle, its route and its costs, with photos of the bills.',
        'Shows where your sales reps are on the road, and their sales targets.',
      ],
      check: 'Everything that leaves on a vehicle is linked to that load, so you can see what came back and what was sold.',
    },
    {
      title: 'Sell',
      text: 'Invoices & POS',
      who: 'Sales reps, drivers and shop cashiers',
      summary: 'You sell on the routes and over the counter in your shops.',
      does: [
        'Prints delivery orders and turns them into invoices.',
        'Takes cash, cheques, bank transfers or credit.',
        'Handles returns and exchanges.',
        'Runs a simple shop till that keeps working through short internet drops.',
      ],
      check: 'Each shop opens and closes its cash drawer every day, and credit sales are confirmed before they count.',
    },
    {
      title: 'Bank',
      text: 'Cash & approvals',
      who: 'Accountant',
      summary: 'Money from drivers and shops comes in, and suppliers get paid.',
      does: [
        'Shows live cash, bank and cheque balances for each company and bank account.',
        'Collects the cash drivers hand over and the takings shops send at day close.',
        'Prints cheques and keeps the cheque book, petty cash and full accounts.',
      ],
      check: 'Money counts only after the accountant accepts it, and supplier payments are approved first, with the balance shown before and after.',
    },
  ],
  controls: [
    {
      title: 'Stock control',
      text: 'Stock goes up only when the store keeper accepts a delivery, and goes down only through production, loads and sales. Losses show up in days, not at month-end.',
    },
    {
      title: 'Payment approval',
      text: 'One person asks for a supplier payment and the accountant approves it. Cash from shops and drivers counts only when the office accepts it. No paying twice.',
    },
    {
      title: 'Audit history',
      text: 'Recipes, plans and paid records are kept, never quietly deleted. You can always see who did what, and when.',
    },
  ],
};

/**
 * "Built for your industry" on the home page (components/home/Industries.tsx) and the footer's industry list.
 * Each `art` key picks a drawing in components/home/IndustryArt.tsx; `short` is the footer label.
 */
export const industries = {
  eyebrow: 'MADE FOR MANUFACTURERS',
  title: 'Built for your industry.',
  items: [
    { name: 'Food & Beverage Manufacturing', short: 'Food & beverage', examples: 'Food processing, bottled water, juice', art: 'food' },
    { name: 'Textile & Apparel Manufacturing', short: 'Textile & apparel', examples: 'Garments, clothing, fabrics', art: 'textile' },
    { name: 'Chemical Manufacturing', short: 'Chemicals', examples: 'Cleaning products, pesticides', art: 'chemical' },
    { name: 'Pharmaceutical Manufacturing', short: 'Pharmaceuticals', examples: 'Medicines, healthcare products', art: 'pharma' },
    { name: 'Cosmetics & Personal Care', short: 'Cosmetics', examples: 'Soap, shampoo, beauty products', art: 'cosmetics' },
    { name: 'Plastic & Rubber Manufacturing', short: 'Plastic & rubber', examples: 'Bottles, containers, rubber products', art: 'plastic' },
    { name: 'Paper & Packaging Manufacturing', short: 'Paper & packaging', examples: 'Tissue paper, cartons, labels', art: 'paper' },
    { name: 'Furniture Manufacturing', short: 'Furniture', examples: 'Wooden and metal furniture', art: 'furniture' },
    { name: 'Electronics Manufacturing', short: 'Electronics', examples: 'Electronic equipment', art: 'electronics' },
    { name: 'Automotive Manufacturing', short: 'Automotive', examples: 'Vehicle parts and accessories', art: 'automotive' },
    { name: 'Metal & Steel Manufacturing', short: 'Metal & steel', examples: 'Steel products, fabrication', art: 'metal' },
    { name: 'Construction Materials Manufacturing', short: 'Construction materials', examples: 'Cement, bricks, roofing sheets', art: 'construction' },
    { name: 'Coconut & Agricultural Processing', short: 'Coconut & agriculture', examples: 'Coconut oil, coconut milk, spices', art: 'coconut' },
    { name: 'Industrial Machinery Manufacturing', short: 'Industrial machinery', examples: 'Machines, industrial equipment', art: 'machinery' },
  ],
} as const;

/**
 * Customer stories. Real stories are added and published in the admin panel (Admin › Customers) and read from the
 * platform API (see lib/stories.ts). The featured story is shown large, with its results; the rest go in the grid.
 *
 * The sample stories below are only for laying out the section: they show (with a "Sample story" badge) when no
 * story is published yet, and never in production. With nothing published, the section and its menu link are hidden.
 */
export type CustomerStory = {
  id?: number;
  company: string;
  industry: string;
  place?: string | null;
  person: string;
  role?: string | null;
  quote: string;
  /** Short before-and-after facts, shown with the large story. */
  results?: { value: string; label: string }[];
  /** A path in public/ or a full address (logos uploaded in the admin panel). */
  logo?: string | null;
  featured?: boolean;
  sample?: boolean;
};

const sampleStories: CustomerStory[] = [
  {
    company: 'Sample Sweets (Pvt) Ltd',
    industry: 'Sweets',
    place: 'Kurunegala',
    person: 'Customer name',
    role: 'Managing Director',
    quote:
      'We used to find out what we had in stock at the end of the month. Now the store, the factory and the lorries work from the same numbers, and I can see the day’s sales before I leave the office.',
    results: [
      { value: 'Same day', label: 'stock position, instead of month-end counts' },
      { value: '3 routes', label: 'loaded, invoiced and settled from one screen' },
      { value: 'Every GRN', label: 'checked by the store before stock goes up' },
    ],
    sample: true,
  },
  {
    company: 'Sample Bakery',
    industry: 'Bakery',
    place: 'Kandy',
    person: 'Customer name',
    role: 'Owner',
    quote: 'Recipes, batches and outlet sales are finally in one place. Our outlets know what is coming before the van arrives.',
    sample: true,
  },
  {
    company: 'Sample Spice Mills',
    industry: 'Spices',
    place: 'Matale',
    person: 'Customer name',
    role: 'Accountant',
    quote: 'Supplier payments go through approval, and cheques are printed from the system. Month-end closing takes days less.',
    sample: true,
  },
  {
    company: 'Sample Coconut Products',
    industry: 'Coconut products',
    place: 'Chilaw',
    person: 'Customer name',
    role: 'Factory Manager',
    quote: 'Attendance from the fingerprint machine goes straight into payroll. No more copying registers on the last day of the month.',
    sample: true,
  },
];

export const customerStories = {
  eyebrow: 'CUSTOMER STORIES',
  title: ['Food makers growing', 'with Ceylon ERP.'],
  intro: 'Factories, bakeries and distributors run their day on one connected system.',
  sampleNote: 'Sample stories for layout only. Publish real stories in Admin › Customers; samples never show in production.',
  share: { text: 'Already using Ceylon ERP?', label: 'Share your story', href: '/#demo' },
  samples: sampleStories,
};

export const pricing = {
  eyebrow: 'CLEAR PRICING',
  title: 'No per-user licence.',
  plans: [
    {
      label: 'FREE TRIAL',
      price: '$0',
      unit: `for ${plan.trialDays} days`,
      text: 'Every module, your own address and your own database. A card is saved at sign-up; nothing is charged during the trial.',
      cta: { label: 'Start free trial', href: '/register' },
    },
    {
      label: 'WEEKLY SUBSCRIPTION',
      price: `$${plan.amount}`,
      unit: `every ${plan.everyDays} days`,
      text: 'Unlimited users. Cloud hosting, daily encrypted backups, updates and working-day support included.',
      cta: { label: 'Start free trial', href: '/register' },
      featured: true,
    },
    {
      label: 'GUIDED SETUP · OPTIONAL',
      price: 'Ask for a quote',
      text: 'Data loading, staff training and a parallel run with your current system, plus add-ons such as recall tracing and Sinhala screens.',
      cta: { label: 'Book a call', href: '/#demo' },
    },
  ],
  fine: `Prices in US dollars (${plan.currency}), charged every ${plan.everyDays} days to the saved card after the ${plan.trialDays}-day free trial.`,
};

// The price wording (eyebrow and the last benefit) comes from planWording(), so it follows the live plan.
export const register = {
  title: ['Register your business.', 'Start in minutes.'],
  intro: 'Tell us about your company and save a card. We set up your own Ceylon ERP system with its own address, ready for you and your staff to sign in.',
  benefits: [
    { title: 'Your own address', text: 'Your team signs in at yourcode.ceylonerp.com, separate from every other company.' },
    { title: 'Your own private database', text: 'Your records are stored apart from other businesses, backed up and never shared.' },
    { title: 'Everything switched on', text: 'Production, stock, distribution, outlets, HR, payroll and accounts from day one.' },
  ],
  help: 'Prefer a guided start? Call us on',
  cardNote: 'Your card is entered on PayHere’s secure payment page. Ceylon ERP never sees or stores your card number.',
  steps: ['Checking your details', 'Creating your private database', 'Building your system', 'Adding your admin login'],
};

export const finalCta = {
  eyebrow: "LET'S BUILD YOUR NEXT CHAPTER",
  title: 'Let us walk your factory floor.',
  text: 'Book a free one-hour on-site walkthrough. Map your operations and explore how Ceylon ERP can support your business.',
};

export const suppliers = {
  eyebrow: 'FOR SUPPLIERS · FREE LISTING',
  title: ['Supply food makers.', 'Get found where they buy.'],
  intro:
    'List your business in the Ceylon ERP supplier directory. Bakeries, sweet makers and food factories using Ceylon ERP search it when they need ingredients, packaging or services, and add you to their supplier list in one click.',
  benefits: [
    { title: 'Free to list', text: 'There is no charge to suppliers for being in the directory.' },
    { title: 'Found by what you supply', text: 'Companies search by category and by the districts you deliver to.' },
    { title: 'Added in one click', text: 'A company adds you straight into its purchase orders and goods received notes. No retyping.' },
    { title: 'Told when you are added', text: 'We email you each time a company adds you, with how to reach them.' },
  ],
  review: 'Every new supplier is checked by our team, usually within one working day, before it appears in the directory.',
  help: 'Questions about listing? Call us on',
};

/* ---------- /about: what Ceylon ERP is, in plain words (from docs/ceylon-erp-project-report.md) ---------- */

export const about = {
  eyebrow: 'ABOUT CEYLON ERP',
  title: ['One system for your', 'whole food business.'],
  intro:
    'Ceylon ERP is a computer system that helps food makers and sellers run their business in one place. You buy, make, sell, collect money and pay your staff, all in one system that opens in any web browser.',
  quickFacts: [
    { value: 'One place', label: 'for buying, making, selling and money' },
    { value: 'Any browser', label: 'on a computer, tablet or phone' },
    { value: '40+ reports', label: 'ready when you need them' },
    { value: 'Any country', label: 'set your own country and currency' },
  ],

  problem: {
    eyebrow: 'THE PROBLEM',
    title: 'Many hands, many books.',
    text: 'In a food business, stock and money pass through many people every day:',
    steps: [
      'The buyer orders flour, sugar and oil.',
      'The store receives the goods.',
      'The factory turns them into products.',
      'Packers pack them for sale.',
      'Drivers sell on their routes and bring back cash and cheques.',
      'Shops sell over the counter.',
      'The office pays suppliers and staff.',
    ],
    outcome:
      'When each person keeps their own book or spreadsheet, the gaps between them are where stock goes missing, bills get paid twice, and month-end takes days.',
  },

  idea: {
    eyebrow: 'THE IDEA',
    title: 'Type it once. See it everywhere.',
    text: 'When something happens, one person enters it once. The system then updates stock, money and reports by itself. Nobody types the same thing again.',
    flow: ['Buy', 'Receive', 'Make', 'Pack', 'Sell', 'Get paid', 'See the numbers'],
  },

  features: {
    eyebrow: 'WHAT YOU CAN DO',
    title: 'Everything from sugar to cash.',
    intro: 'Ceylon ERP covers the full journey of a food business. Here is what each part does, in plain words.',
    items: [
      {
        title: 'Buying and the store',
        points: [
          'Keep a list of your suppliers.',
          'Send purchase orders and print them on any paper, even dot-matrix.',
          'Record what arrives, what is accepted and what is sent back.',
          'Stock goes up only when the store keeper accepts the goods.',
        ],
      },
      {
        title: 'Stock',
        points: [
          'See how much of each item you have, in every store.',
          'See which items are running low.',
          'Move stock to your shops.',
          'Know what your stock is worth.',
        ],
      },
      {
        title: 'Making products',
        points: [
          'Save your recipes: what goes into one batch.',
          'Plan production by day and shift.',
          'The system checks you have enough materials before you start.',
          'Record quality checks, packing and barcode labels.',
          'See the real cost of each batch.',
        ],
      },
      {
        title: 'Delivery and sales',
        points: [
          'Keep customers, routes, vehicles and drivers.',
          'Load vehicles, print delivery orders and invoices.',
          'Take cash, cheques, bank transfers or credit.',
          'Handle returns and exchanges.',
          'See where your sales reps are and how they meet their targets.',
        ],
      },
      {
        title: 'Shops (point of sale)',
        points: [
          'A simple till screen for your shops, with a touch-screen mode.',
          'Keeps working through short internet drops.',
          'Open and close the cash drawer each day.',
          'Loyalty customers and shop sales reports.',
        ],
      },
      {
        title: 'Money and accounts',
        points: [
          'Cash, bank and cheque balances for each company and bank account.',
          'Pay suppliers only after the accountant approves.',
          'Cheque book, cheque printing and petty cash.',
          'Full accounts: journals, trial balance, profit and loss, balance sheet.',
          'Optional VAT, with tax invoices and the VAT return.',
        ],
      },
      {
        title: 'Staff and pay',
        points: [
          'Employee records with photos.',
          'Fingerprint machines mark staff in and out as they arrive.',
          'Fixed, rotating and flexible shifts.',
          'Leave requests and approvals.',
          'Pay worked out from real attendance. Print payslips.',
          'Payroll returns, such as EPF, ETF and APIT in Sri Lanka.',
        ],
      },
      {
        title: 'Reports and control',
        points: [
          'More than 40 reports: sales, stock, production, staff and money.',
          'A business overview of today in one screen.',
          'Each person gets their own login, with access set by their job.',
          'Several companies or branches in one system.',
          'Messages and notices inside the system.',
        ],
      },
    ],
  },

  checks: {
    eyebrow: 'BUILT-IN CHECKS',
    title: 'Mistakes are stopped, not found later.',
    intro: 'The system follows the same rules a careful owner would. These checks protect your stock and your money.',
    items: [
      { title: 'The store controls stock', text: 'Stock goes up only when the store keeper accepts the delivery.' },
      { title: 'The accountant controls payments', text: 'A supplier is paid only after the accountant approves it.' },
      { title: 'Cash must be handed over', text: 'Money from shops and drivers counts only when the office accepts it.' },
      { title: 'One person asks, another approves', text: 'The person who asks for a payment is not the person who releases it.' },
      { title: 'History cannot be erased', text: 'Recipes and records already used or paid are kept, never quietly deleted.' },
      { title: 'Every step is recorded', text: 'You can see who did what, and when.' },
    ],
  },

  beforeAfter: {
    eyebrow: 'BEFORE AND AFTER',
    title: 'What changes in your business.',
    rows: [
      { area: 'Buying', before: 'Orders by phone and paper.', after: 'Orders based on real stock and recipes. Fewer missing deliveries.' },
      { area: 'Stock', before: 'Counted at month-end. Differences nobody can explain.', after: 'Stock moves only through recorded steps. Losses show up in days, not months.' },
      { area: 'Production cost', before: 'A guess.', after: 'The real cost of every batch, so you can set better prices.' },
      { area: 'Route sales', before: 'Driver books checked by hand.', after: 'Loads, invoices, returns and cash linked together. Faster, with fewer cash differences.' },
      { area: 'Paying suppliers', before: 'From memory or files. Risk of paying twice.', after: 'Ask, approve, pay. You always know what you owe.' },
      { area: 'Cash', before: 'Known at month-end.', after: 'Live cash, bank and cheque balances every day.' },
      { area: 'Salaries', before: 'A spreadsheet and arguments about late days.', after: 'Worked out from each person’s own shift and real attendance.' },
      { area: 'Management', before: 'Reports put together by hand.', after: 'Reports on demand, with today’s numbers.' },
    ],
  },

  local: {
    eyebrow: 'FITS HOW YOU WORK',
    title: 'Works the way your business does.',
    items: [
      'Your own currency',
      'Dot-matrix printing',
      'Cheque printing and cheque registers',
      'Customer cheques used to pay suppliers',
      'Rotating factory shifts',
      'Fingerprint attendance',
      'Sri Lanka payroll returns (EPF, ETF, APIT)',
      'VAT when you need it',
    ],
  },

  people: {
    eyebrow: 'WHO USES IT',
    title: 'Everyone has their own screen.',
    intro: 'Each person signs in with their own login. What they can open depends on their job.',
    roles: [
      { role: 'Owners and directors', does: 'See sales, stock, cost and cash for the whole business.' },
      { role: 'Accountants', does: 'Approve payments, keep the books and the bank in order.' },
      { role: 'Store keepers', does: 'Accept deliveries and look after stock.' },
      { role: 'Production managers', does: 'Plan batches and record what was made.' },
      { role: 'Sales reps and drivers', does: 'Load, sell, collect and hand over cash.' },
      { role: 'Shop cashiers', does: 'Sell at the counter and close the day.' },
      { role: 'HR', does: 'Manage staff, leave, attendance and pay.' },
    ],
  },

  tips: {
    eyebrow: 'GETTING THE MOST FROM IT',
    title: 'Five simple habits.',
    items: [
      { title: 'Use one record', text: 'Once you start, stop keeping the same thing in spreadsheets. The value comes from everything being in one place.' },
      { title: 'Give each person their job', text: 'The store keeper accepts goods, the accountant approves payments. Everyone uses their own login.' },
      { title: 'Look every week', text: 'Check stock differences, waste, waiting approvals, what you owe and what drivers collected.' },
      { title: 'Keep recipes and prices up to date', text: 'Your production cost is only as good as your recipes.' },
      { title: 'Set each person’s shift', text: 'Then late time and overtime are worked out for you, not argued about.' },
    ],
  },

  goodToKnow: {
    eyebrow: 'GOOD TO KNOW',
    title: 'Honest answers.',
    items: [
      { q: 'Do I need to install anything?', a: 'No. It opens in a web browser. The shop till can also be added to the home screen like an app.' },
      { q: 'What if the internet drops?', a: 'The shop till keeps working through short drops. The rest of the system needs an internet connection.' },
      { q: 'Which languages?', a: 'English for now. Sinhala and Tamil for shop, driver and attendance screens are planned.' },
      { q: 'How many people can use it?', a: 'Add the people you need. Each person gets their own login.' },
      { q: 'How do we start?', a: 'Start a free trial, or let us visit and set it up with you. We suggest running it next to your old records for a few weeks first.' },
    ],
  },

  glossary: {
    eyebrow: 'WORDS YOU MAY SEE',
    title: 'A short word list.',
    items: [
      { word: 'ERP', meaning: 'Enterprise resource planning: one system that runs the whole business.' },
      { word: 'PO', meaning: 'Purchase order: what you ask a supplier to send.' },
      { word: 'GRN', meaning: 'Goods received note: what actually arrived at the store.' },
      { word: 'Recipe (BOM)', meaning: 'The list of materials needed to make one batch.' },
      { word: 'DO', meaning: 'Delivery order: the goods a driver takes to a customer.' },
      { word: 'POS', meaning: 'Point of sale: the till in your shop.' },
      { word: 'EPF / ETF', meaning: 'Employee provident and trust funds: staff savings paid each month (Sri Lanka).' },
      { word: 'APIT', meaning: 'The income tax taken from salaries (Sri Lanka).' },
    ],
  },

  maker: {
    eyebrow: 'WHO BUILDS IT',
    title: 'Built in Sri Lanka by SoftCode LK.',
    text: 'Ceylon ERP is built and supported by SoftCode LK (Pvt) Ltd. It started inside a real sweets and bakery business, so it is shaped by real factory floors, delivery routes and shop counters. Today we build it for food businesses in every country.',
  },
};

/* ---------- Home: SaaraAI, the assistant inside the ERP (frontend /dashboard/assistant) ---------- */

export const saara = {
  eyebrow: 'MEET SAARAAI',
  name: 'SaaraAI',
  title: ['Your AI helper,', 'built into Ceylon ERP.'],
  intro:
    'Ask SaaraAI in plain words. It explains how to get a task done, drafts your documents, outlines a process step by step and lists the checks you should not miss. It is right there in the ERP, one click from your work.',
  modes: [
    { key: 'help', label: 'Help', title: 'Get help', text: 'Short, clear steps for everyday tasks.' },
    { key: 'document', label: 'Document', title: 'Draft documents', text: 'SOPs, memos and staff instructions, ready to copy.' },
    { key: 'graph', label: 'Graph', title: 'Map a process', text: 'A step-by-step flow outline you can open in diagram tools.' },
    { key: 'details', label: 'Detail Finder', title: 'Find the details', text: 'Key checks, risks and follow-ups in a short list.' },
  ],
  // Example questions and answers shown in the demo window (written to show the style, not live answers).
  examples: [
    {
      mode: 'help',
      question: 'How do I record a customer return with damaged items?',
      answer: [
        'Open the invoice and choose Return.',
        'Enter the quantity returned and mark the damaged items.',
        'Check the deduction, then confirm.',
        'Stock and the customer balance update for you.',
      ],
    },
    {
      mode: 'document',
      question: 'Write a one-page SOP for checking goods received.',
      answer: [
        'Purpose: make sure we only accept what we ordered, in good condition.',
        '1. Match the delivery to the purchase order.',
        '2. Count, weigh and check expiry dates.',
        '3. Record accepted and rejected quantities on the GRN.',
        '4. Store keeper accepts; stock goes up.',
      ],
    },
    {
      mode: 'graph',
      question: 'Show the flow from invoice to payment.',
      answer: ['Invoice → Delivery → Return check', 'Return check → Deduction → Payment', 'Payment → Cash handover → Closed'],
    },
    {
      mode: 'details',
      question: 'What should I check before a vehicle leaves with a load?',
      answer: ['Load matches the delivery orders.', 'Batches and expiry dates are right.', 'Route and driver are set.', 'Cash bag and receipt book handed over.'],
    },
  ],
  points: ['Answers in seconds', 'Copy any answer with one click', 'Ready-made questions to start from', 'Available on selected plans'],
  note: 'SaaraAI uses OpenAI to write its answers. What you type is sent to OpenAI to create the reply, so do not include passwords or personal details. It gives general guidance and does not read your company data.',
};

/* ---------- /learn: Ceylon ERP Academy (training, certificate, job support, video tutorials) ---------- */

export const academy = {
  eyebrow: 'CEYLON ERP ACADEMY',
  title: ['Learn ERP.', 'Earn a certificate.', 'Find your next job.'],
  intro:
    'Our training program teaches you to run a real business system, step by step, from buying and stock to production, sales, accounts and payroll. Finish the program and you receive a Ceylon ERP certificate, and our team helps you look for work.',
  highlights: [
    { title: 'Practical training', text: 'Learn by doing, on the same system real food businesses use every day.' },
    { title: 'A valuable certificate', text: 'Show employers you can work with a real ERP system, not just spreadsheets.' },
    { title: 'Help to find a job', text: 'We help you prepare and connect you with companies that need ERP skills.' },
  ],

  audience: {
    eyebrow: 'WHO IT IS FOR',
    title: 'Made for anyone who wants to grow.',
    items: [
      { who: 'Students and school leavers', why: 'Start your career with skills companies ask for.' },
      { who: 'Job seekers', why: 'Add a practical, certified skill to your CV.' },
      { who: 'Office and accounts staff', why: 'Move from paper and spreadsheets to a modern system.' },
      { who: 'Store keepers and supervisors', why: 'Learn the full flow, not just your own screen.' },
      { who: 'Teams of our customers', why: 'Train new staff quickly and the right way.' },
      { who: 'Business owners', why: 'Understand your numbers and what your team does.' },
    ],
  },

  modules: {
    eyebrow: 'WHAT YOU WILL LEARN',
    title: 'The whole business, one step at a time.',
    items: [
      { title: 'ERP basics', text: 'What an ERP is, signing in, finding your way, roles and approvals.' },
      { title: 'Buying and the store', text: 'Suppliers, purchase orders, goods received notes (GRN) and returns.' },
      { title: 'Stock', text: 'Stock levels, transfers, expiry dates and stock value.' },
      { title: 'Production', text: 'Recipes, production plans, batches, quality checks and packing.' },
      { title: 'Sales and distribution', text: 'Customers, routes, vehicle loads, delivery orders, invoices and returns.' },
      { title: 'Shops (POS)', text: 'The shop till, cash drawer and closing the day.' },
      { title: 'Accounts', text: 'Cash, bank and cheques, approvals, journals, VAT and financial reports.' },
      { title: 'Staff and pay', text: 'Attendance, shifts, leave, payroll and payslips.' },
      { title: 'Reports and SaaraAI', text: 'Reading reports, and asking the AI assistant for help.' },
    ],
  },

  steps: {
    eyebrow: 'HOW IT WORKS',
    title: 'Five steps to certified.',
    items: [
      { title: 'Join a class', text: 'Contact us to book your place in the next class.' },
      { title: 'Learn and practise', text: 'Our team teaches each part, and you practise every step yourself.' },
      { title: 'Show what you can do', text: 'Complete a final practical assessment.' },
      { title: 'Get your certificate', text: 'Receive your Ceylon ERP certificate.' },
      { title: 'Get job support', text: 'We help you prepare and look for the right job.' },
    ],
  },

  certificate: {
    eyebrow: 'YOUR CERTIFICATE',
    title: 'Proof that you can do the job.',
    text: 'When you finish the program, you receive a certificate from SoftCode LK (Pvt) Ltd, the makers of Ceylon ERP. It tells employers you have learned to use a real ERP system from start to finish.',
    points: ['Issued by the company that builds Ceylon ERP', 'Shows the program you completed', 'Ready to add to your CV and job applications'],
    sample: { heading: 'Certificate of Completion', line: 'This is to certify that', name: 'Your Name', course: 'has successfully completed the Ceylon ERP Training Program', signer: 'SoftCode LK (Pvt) Ltd' },
  },

  jobs: {
    eyebrow: 'JOB SUPPORT',
    title: 'We help you find work.',
    text: 'Learning is the first step. Getting the job is the next one, and we help you with that too.',
    points: [
      { title: 'CV and interview help', text: 'We help you show your new ERP skills on your CV and in interviews.' },
      { title: 'Introductions to companies', text: 'With your permission, we share your details with companies that need ERP skills, including businesses that use Ceylon ERP.' },
      { title: 'Job news', text: 'We let our certified learners know about openings we hear about.' },
    ],
    note: 'We work hard to help, but we cannot promise a job. Your effort and your results matter most.',
  },

  videos: {
    eyebrow: 'VIDEO TUTORIALS',
    title: 'Learn at your own pace. Coming soon.',
    text: 'We are recording short video tutorials for our customers and learners: one topic at a time, in plain words. Watch any time, as often as you need.',
    soon: 'Coming soon',
    // Add a YouTube video id to a tutorial to publish it on the page, e.g. { ..., youtubeId: 'abc123XYZ' }.
    items: [
      { title: 'Your first day in Ceylon ERP', topic: 'Basics' },
      { title: 'Purchase orders and receiving goods', topic: 'Buying and store' },
      { title: 'Recipes, plans and batch costs', topic: 'Production' },
      { title: 'Loading vehicles and selling on routes', topic: 'Sales' },
      { title: 'Using the shop till', topic: 'Shops' },
      { title: 'Approvals, cash and the main account', topic: 'Accounts' },
      { title: 'Attendance, leave and payroll', topic: 'Staff and pay' },
      { title: 'Getting help from SaaraAI', topic: 'SaaraAI' },
    ] as { title: string; topic: string; youtubeId?: string }[],
  },

  faq: {
    eyebrow: 'QUESTIONS',
    title: 'Good to know.',
    items: [
      { q: 'Do I need experience?', a: 'No. If you can use a computer and a web browser, you can join. We start from the basics.' },
      { q: 'When are the classes, and what do they cost?', a: 'Class dates, times and fees are shared when each new class opens. Message us or call, and we will tell you about the next one.' },
      { q: 'Is the certificate included?', a: 'Yes. Everyone who completes the program and passes the final assessment receives the certificate.' },
      { q: 'Will I get a job?', a: 'We help you prepare and introduce you to companies, but we cannot promise a job.' },
      { q: 'We already use Ceylon ERP. Can our staff join?', a: 'Yes. Training your team is one of the best ways to get the most from the system. Ask us about training for your company.' },
      { q: 'When will the video tutorials be ready?', a: 'We are recording them now. They will appear on this page, and we will let our customers know.' },
    ],
  },

  cta: {
    title: 'Ready to start learning?',
    text: 'Register in two minutes, or ask us about the next class. We are happy to answer any question.',
    chatMessage: 'Hello! I would like to know about the next Ceylon ERP training class (dates, fees and how to join).',
    button: 'Ask about the next class',
  },

  // Registration form (#register), for learners and job seekers. Answers are saved for the team in Admin › Learners.
  register: {
    eyebrow: 'REGISTER NOW',
    title: 'Register with the academy.',
    intro: 'Tell us a little about yourself. It takes about two minutes and there is nothing to pay today.',
    types: [
      { value: 'learner', icon: '🎓', title: 'I want to learn', text: 'Join a training class and earn the certificate.' },
      { value: 'job_seeker', icon: '💼', title: 'I am looking for a job', text: 'Tell us the work you want. We help you prepare and connect.' },
      { value: 'both', icon: '🚀', title: 'Both', text: 'Learn ERP, get certified, then get help finding work.' },
    ],
    current: [
      { value: 'student', label: 'Student or school leaver' },
      { value: 'employed', label: 'Working' },
      { value: 'not_working', label: 'Not working right now' },
      { value: 'business_owner', label: 'Business owner' },
      { value: 'other', label: 'Other' },
    ],
    experience: [
      { value: 'none', label: 'None yet' },
      { value: 'some', label: 'A little' },
      { value: 'experienced', label: 'I use one at work' },
    ],
    modes: [
      { value: 'online', label: 'Online' },
      { value: 'classroom', label: 'In a classroom' },
      { value: 'either', label: 'Either is fine' },
    ],
    consent: 'Ceylon ERP may contact me by phone, WhatsApp or email about training and jobs.',
    share: 'Share my details with companies that are hiring, including businesses that use Ceylon ERP.',
    privacy: 'We use your details only for the academy and job support, and we never sell them.',
    next: {
      title: 'What happens next',
      items: [
        { title: 'We get in touch', text: 'Our team calls or emails you to say hello and answer your questions.' },
        { title: 'You join a class', text: 'We share the dates, times and fees of the next class that suits you.' },
        { title: 'Learn and get certified', text: 'Practise on the real system and earn your certificate.' },
        { title: 'Get job support', text: 'If you are looking for work, we help you prepare and connect you with companies.' },
      ],
    },
    done: {
      title: 'You are registered!',
      text: 'Thank you. We have emailed you a copy with your reference number. Our team will contact you soon.',
      again: 'Register someone else',
      ask: 'Ask us a question',
      askMessage: 'Hello! I just registered with the Ceylon ERP Academy and have a question.',
    },
  },
  // Short version for the home page.
  teaser: {
    eyebrow: 'CEYLON ERP ACADEMY',
    title: 'Learn ERP with us.',
    text: 'Join our training program, earn a valuable certificate, and get help to find a job. Video tutorials for our customers are coming soon.',
    points: ['Practical training', 'Certificate on completion', 'Help to find a job', 'Video tutorials (coming soon)'],
    link: 'Explore the academy',
    register: 'Register to learn or find a job',
  },
};

/** Site footer (every public page). Links to home sections use '/#id' so they work from any page. */
export const footer = {
  cta: {
    eyebrow: 'READY WHEN YOU ARE',
    title: ['Run your whole food business', 'on one system.'],
    text: 'Production, stock, sales, staff and accounts, connected, with SaaraAI to help along the way. Try every module free.',
    chat: 'Chat with us',
    chatMessage: 'Hi! I would like to know more about Ceylon ERP for my business.',
    points: [`${plan.trialDays}-day free trial`, 'Unlimited users', 'Your own private database', 'Daily encrypted backups'],
  },
  about: 'One connected system for food makers: from raw materials to finished goods, from the factory to the shop, from the sale to the accounts.',
  columns: [
    {
      title: 'Product',
      links: [
        { label: 'Solutions', href: '/#solutions' },
        { label: 'SaaraAI assistant', href: '/#saara' },
        { label: 'How it works', href: '/#strategy' },
        { label: 'Pricing', href: '/#pricing' },
        { label: 'Smart factory (hardware & IoT)', href: '/smart-factory' },
        { label: 'Custom ERP for your industry', href: '/custom-erp' },
        { label: 'Start free trial', href: '/register' },
      ],
    },
    {
      title: 'Company',
      links: [
        { label: 'About Ceylon ERP', href: '/about' },
        { label: 'Customer stories', href: '/#customers' },
        { label: 'Ceylon ERP Academy', href: '/learn' },
        { label: 'Book a demo', href: '/#demo' },
      ],
    },
  ],
  industriesTitle: 'Industries',
  origin: 'Built in Sri Lanka · Built for the world',
  rights: 'All rights reserved.',
  top: 'Back to top',
};

/**
 * Custom ERP for other industries (/custom-erp, and the call-out under "Built for your industry" on the home page).
 * Requests are saved for the team in Admin › Custom ERP.
 */
export const customErp = {
  eyebrow: 'CUSTOM ERP · ANY INDUSTRY',
  title: ['Not a food business?', 'We shape it around yours.'],
  intro:
    'Ceylon ERP grew up on food factory floors, but its core (buying, stock, production, sales, people and accounts) fits almost any business. Tell us how yours works, and we will fit Ceylon ERP to it.',
  examples: ['Garment factory', 'Textiles', 'Pharmacy', 'Hardware', 'Construction', 'Printing & packaging', 'Furniture', 'Cosmetics', 'Agriculture & plantations', 'Logistics', 'Retail chain', 'Automotive parts'],
  button: 'Request a custom ERP',

  fit: {
    eyebrow: 'WHAT WE CAN FIT',
    title: 'Built from parts that already work.',
    items: [
      { icon: '🏷️', title: 'Your products', text: 'Styles, sizes and colours; batches and expiry dates; serial numbers; metres, kilos or pieces.' },
      { icon: '⚙️', title: 'Your production steps', text: 'Cutting, sewing, finishing and packing, or whatever steps your work goes through.' },
      { icon: '💵', title: 'How you pay people', text: 'Monthly salaries, daily wages, piece rates, shifts and overtime.' },
      { icon: '🧾', title: 'Your documents', text: 'Invoices, delivery notes, job cards and reports in your own layout.' },
      { icon: '✅', title: 'Your approvals', text: 'Who checks and approves what, before money or stock moves.' },
      { icon: '🏭', title: 'Your locations', text: 'Factories, warehouses, shops and offices, each with its own stock and people.' },
    ],
  },

  steps: {
    eyebrow: 'HOW IT WORKS',
    title: 'From your first message to go-live.',
    items: [
      { title: 'Tell us about your business', text: 'Fill in the form below. It takes about three minutes.' },
      { title: 'We talk, or visit', text: 'We learn how your work flows, on a call or on your floor.' },
      { title: 'You get a clear proposal', text: 'What we will build, how long it takes and what it costs.' },
      { title: 'We build, train and launch', text: 'We set it up, load your data and train your team.' },
    ],
  },

  form: {
    eyebrow: 'REQUEST A CUSTOM ERP',
    title: 'Tell us how your business works.',
    intro: 'There is no cost and no commitment. We read every request and get back to you.',
    other: 'Other',
    sizes: [
      { value: '1-10', label: '1–10' },
      { value: '11-50', label: '11–50' },
      { value: '51-200', label: '51–200' },
      { value: '201-500', label: '201–500' },
      { value: '500+', label: '500+' },
    ],
    modules: [
      'Production',
      'Stock & warehouse',
      'Purchasing',
      'Sales & invoicing',
      'Customer orders',
      'Distribution & delivery',
      'Shops (POS)',
      'Accounts & VAT',
      'HR & payroll',
      'Approvals',
      'Reports & dashboards',
      'Mobile access',
    ],
    timelines: [
      { value: 'asap', label: 'As soon as possible' },
      { value: '1-3_months', label: 'In 1–3 months' },
      { value: '3-6_months', label: 'In 3–6 months' },
      { value: 'exploring', label: 'Just exploring' },
    ],
    contactBy: [
      { value: 'phone', label: 'Phone call' },
      { value: 'whatsapp', label: 'WhatsApp' },
      { value: 'email', label: 'Email' },
      { value: 'meeting', label: 'Meet in person' },
    ],
    requirementsHint: 'What do you make or sell? How does work move from order to delivery? What is hard today?',
    consent: 'Ceylon ERP may contact me about this request.',
    privacy: 'We use your details only to answer this request, and we never share or sell them.',
    side: [
      { value: 'No cost', label: 'to ask, or for the first talk' },
      { value: 'Your way', label: 'products, steps, documents and approvals' },
      { value: 'One system', label: 'with SaaraAI and all the core modules' },
    ],
    done: {
      title: 'Thank you! We have your request.',
      text: 'We have emailed you a copy with your reference number. Our team will read your requirements and contact you soon.',
      again: 'Send another request',
      ask: 'Chat with us now',
      askMessage: 'Hello! I just sent a custom ERP request and have a question.',
    },
  },

  // Call-out under "Built for your industry" on the home page.
  teaser: {
    title: 'Don’t see your industry?',
    text: 'Hardware, logistics, retail chains, plantations and more. We customise Ceylon ERP for the way your business works.',
    // Businesses not already shown in the industry cards above.
    examples: ['Hardware', 'Logistics', 'Retail chain', 'Agriculture & plantations', 'Printing & packaging', 'Construction'],
  },
};

/**
 * Smart factory: hardware we install and connect to Ceylon ERP (/smart-factory, and a section on the home page).
 * Each service's `key` picks its icon (components/smart/ServiceIcon.tsx).
 */
export const smartFactory = {
  eyebrow: 'SMART FACTORY · HARDWARE & IoT',
  title: ['Connect your factory', 'to Ceylon ERP.'],
  intro:
    'We install smart devices in your factory, stores, vehicles and offices, and connect them to Ceylon ERP. Vehicles, cold rooms, fingerprint machines, solar panels, cameras and doors report straight into the system, so you see what is happening without anyone typing it in.',
  primary: 'Book a free site visit',
  chatMessage: 'Hello! I would like a free site visit to talk about smart factory devices (GPS, sensors, fingerprint, solar, CCTV or door locks).',

  hardware: {
    eyebrow: 'HOW IT WORKS',
    title: 'Small, smart boards. One connected system.',
    text: 'Each device is built around a small, reliable controller board such as the ESP32 or Arduino. It reads its sensor or machine and sends the data over Wi-Fi or the mobile network to your Ceylon ERP, where it appears next to your orders, stock, staff and accounts.',
    flow: [
      { title: 'Sensor or device', text: 'GPS, temperature probe, fingerprint reader, solar inverter, camera or lock.' },
      { title: 'Controller board', text: 'An ESP32 or Arduino reads it, every few seconds or minutes.' },
      { title: 'Secure connection', text: 'Wi-Fi, 4G or a wired network sends the data safely.' },
      { title: 'Ceylon ERP', text: 'Screens, alerts and reports for the right people.' },
    ],
    parts: ['ESP32', 'Arduino', 'Wi-Fi', '4G / GSM', 'GPS modules', 'Temperature & humidity sensors', 'Fingerprint readers', 'RFID cards', 'Solar inverters', 'IP cameras', 'Smart locks', 'Relays & alarms'],
  },

  services: {
    eyebrow: 'OUR SERVICES',
    title: 'Installed by us. Connected to your ERP.',
    intro: 'Choose one service or combine them. We install, connect, test and look after every device.',
    seeLabel: 'What you see in Ceylon ERP',
    goodLabel: 'Good for',
    askLabel: 'Ask about this',
    items: [
      {
        key: 'gps',
        short: 'GPS',
        title: 'GPS vehicle tracking',
        text: 'We fit GPS trackers in your lorries, vans and bikes, and connect them to your sales routes and delivery orders.',
        see: ['Where each vehicle is now, on a map', 'The route driven, stops and how long each stop took', 'Deliveries matched to the vehicle and the trip', 'Distance reports for fuel and maintenance'],
        good: 'Distribution routes, delivery vans, sales reps',
      },
      {
        key: 'climate',
        short: 'Temperature',
        title: 'Temperature & humidity monitoring',
        text: 'Sensors in cold rooms, freezers, stores and production areas read the temperature and humidity all day and night.',
        see: ['Live readings for every room', 'An alert when a room is too warm, too cold or too damp', 'A full history saved with each day and batch', 'Reports ready for food safety checks and audits'],
        good: 'Cold rooms, dry stores, bakeries, dairy, spices',
      },
      {
        key: 'fingerprint',
        short: 'Fingerprint',
        title: 'Fingerprint attendance',
        text: 'We install fingerprint machines at your gates and sections, and connect them to staff records in Ceylon ERP.',
        see: ['Who came in and when, without paper registers', 'Attendance matched to shifts, leave and overtime', 'Hours flowing straight into payroll', 'Late and absent reports by section'],
        good: 'Factories, shops and offices of any size',
      },
      {
        key: 'solar',
        short: 'Solar',
        title: 'Solar power linking',
        text: 'We connect your solar system to Ceylon ERP, or plan and install a new one with our partners.',
        see: ['Power made by your panels today, this month and this year', 'Power used and the money saved', 'Energy cost included in your production costs', 'An alert when the system makes less than it should'],
        good: 'Factories with high power bills, rooftop solar',
      },
      {
        key: 'cctv',
        short: 'CCTV',
        title: 'CCTV installation & integration',
        text: 'We install cameras at your gates, stores, production lines and shops, and link them with Ceylon ERP.',
        see: ['Your cameras from the ERP dashboard', 'The video for a moment in the system, such as goods received or a vehicle loaded', 'Recording kept safely for the days you choose', 'Access only for the people you allow'],
        good: 'Stores, gates, cash counters, loading bays',
      },
      {
        key: 'lock',
        short: 'Door locks',
        title: 'Smart door locking',
        text: 'We fit smart locks that open with a fingerprint, card or PIN on stores, cash rooms, labs and offices.',
        see: ['Who may open which door, set by their job in the ERP', 'Every opening recorded with the person and time', 'Access removed at once when someone leaves', 'An alert when a door is forced or left open'],
        good: 'Raw material stores, cash rooms, server rooms',
      },
    ],
  },

  steps: {
    eyebrow: 'FROM VISIT TO GO-LIVE',
    title: 'We handle everything.',
    items: [
      { title: 'Free site visit', text: 'We walk your site and listen to what you need.' },
      { title: 'Design and quote', text: 'You get a clear plan: devices, places and price.' },
      { title: 'Install and connect', text: 'Our team installs, wires and links everything to Ceylon ERP.' },
      { title: 'Train and support', text: 'We train your team, then service and repair the devices.' },
    ],
  },

  why: {
    eyebrow: 'WHY US',
    title: 'One partner for software and hardware.',
    items: [
      { title: 'One system', text: 'Devices report into the same ERP you use for orders, stock, staff and money. No extra apps to check.' },
      { title: 'Start small', text: 'Begin with one service, such as fingerprint attendance, and add more when you are ready.' },
      { title: 'Local support', text: 'Our own team installs, maintains and repairs the devices, and answers when you call.' },
      { title: 'Built to last', text: 'Proven parts, neat wiring and protective boxes for dust, heat and damp factory floors.' },
    ],
  },

  cta: {
    title: 'See what your factory can tell you.',
    text: 'Book a free site visit. We will look at your site and suggest where smart devices help most.',
  },

  // Section on the home page.
  teaser: {
    eyebrow: 'SMART FACTORY',
    title: 'Hardware that talks to your ERP.',
    text: 'GPS for vehicles, temperature and humidity sensors, fingerprint attendance, solar, CCTV and smart door locks, installed by us and connected to Ceylon ERP. Built on ESP32 and Arduino.',
    link: 'Explore smart factory',
  },
};
