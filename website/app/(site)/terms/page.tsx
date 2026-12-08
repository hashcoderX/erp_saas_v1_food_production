import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { type LegalSection } from '@/components/legal/LegalPage';
import { business, legalPages, site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Terms & Conditions · ${site.name}`,
  description: 'The terms for using Ceylon ERP: subscriptions, billing, your data, acceptable use and liability.',
};

/**
 * Keep the billing section in step with the backend (config/billing.php and App\Services\Billing\BillingService):
 * 7-day trial, automatic charges, 3 attempts 24 hours apart, read-only access while unpaid.
 */
const sections: LegalSection[] = [
  {
    id: 'about',
    title: 'About these terms',
    body: (
      <>
        <p>
          These terms are an agreement between you and {business.registeredName}, a company registered in {business.country} (“we”, “us”), which provides{' '}
          {business.tradingName}. They apply when you use this website, register a business, or use a {business.tradingName} system.
        </p>
        <p>
          By registering or using {business.tradingName}, you agree to these terms, our <Link href={legalPages.refund.href}>Refund Policy</Link> and our{' '}
          <Link href={legalPages.privacy.href}>Privacy Policy</Link>. If you register for a business, you confirm that you may act for that business.
        </p>
      </>
    ),
  },
  {
    id: 'service',
    title: 'The service',
    body: (
      <>
        <p>
          {business.tradingName} is online business software (an ERP) provided as a subscription. When you register, we set up a system for your business at its own
          address (yourcode.ceylonerp.com), with its own database. It covers areas such as purchasing, stock, production, sales, outlets and POS, distribution, HR
          and payroll, and accounts, as included in your plan.
        </p>
        <p>
          We deliver the service online. There is nothing to ship. Your system is normally ready within minutes of saving your card, and we confirm by email.
        </p>
      </>
    ),
  },
  {
    id: 'account',
    title: 'Your account',
    body: (
      <ul>
        <li>Give true and complete details when you register, and keep them up to date.</li>
        <li>Keep your passwords private. You are responsible for what is done with the logins you create for your staff.</li>
        <li>Tell us straight away if you think someone has used your account without permission.</li>
        <li>You must be at least 18 years old to register a business.</li>
      </ul>
    ),
  },
  {
    id: 'billing',
    title: 'Fees and billing',
    body: (
      <>
        <h3>Free trial</h3>
        <p>
          New businesses get a 7-day free trial. You save a card when you register, on the secure payment page of our payment provider, PayHere. Nothing is charged
          during the trial.
        </p>
        <h3>Subscription charges</h3>
        <p>
          When the trial ends, your card is charged the price of your plan automatically, and again at the start of each billing period (for example every 30 days),
          until you cancel. The price, currency and billing period are shown on the registration page before you save your card, and on our{' '}
          <Link href="/#pricing">pricing</Link>. Prices include all users; there is no fee per user.
        </p>
        <h3>Card details</h3>
        <p>
          Your card is entered on PayHere’s page, not ours. We never see or store your full card number. PayHere keeps it securely and charges it for us.
        </p>
        <h3>Failed payments</h3>
        <p>
          If a charge fails, we try again after 24 hours, up to 3 times, and email you each time. While a payment is overdue, you and your staff can still sign in
          and view your records, but you cannot add or change them until the payment goes through. If the last attempt fails, we stop charging until you update
          your card.
        </p>
        <h3>Price changes</h3>
        <p>We will tell you by email at least 30 days before a price change applies to you. If you do not agree, you can cancel before it applies.</p>
        <h3>Taxes</h3>
        <p>Prices are shown with any taxes that apply. If a tax changes, the amount charged may change to include it.</p>
      </>
    ),
  },
  {
    id: 'cancel',
    title: 'Cancelling and refunds',
    body: (
      <>
        <p>
          You can cancel at any time by contacting us. Cancelling stops all future charges, and your system stays available until the end of the period you have
          paid for.
        </p>
        <p>
          You can ask for a full refund of any subscription charge within 7 days of the charge. The details are in our{' '}
          <Link href={legalPages.refund.href}>Refund Policy</Link>.
        </p>
      </>
    ),
  },
  {
    id: 'data',
    title: 'Your data',
    body: (
      <>
        <p>
          The records you and your staff enter (your business data) belong to you. We use them only to provide and support your system, as explained in our{' '}
          <Link href={legalPages.privacy.href}>Privacy Policy</Link>. We keep each business’s data in its own database and take daily encrypted backups.
        </p>
        <p>
          You can ask for a copy of your data at any time while you subscribe, and for 30 days after your subscription ends. After that, it is deleted.
        </p>
      </>
    ),
  },
  {
    id: 'ai',
    title: 'The SaaraAI assistant',
    body: (
      <p>
        SaaraAI is an optional AI assistant inside {business.tradingName}. To answer a question, it may read the records your login is allowed to see, and that
        text is sent to our AI provider to write the answer. Like any AI, it can make mistakes: check important figures on the screen before you act on them. It
        can only read records; it cannot change them.
      </p>
    ),
  },
  {
    id: 'use',
    title: 'Acceptable use',
    body: (
      <>
        <p>You agree not to:</p>
        <ul>
          <li>use {business.tradingName} for anything illegal, or to store content you have no right to store</li>
          <li>try to reach another business’s system or data, or get round security or access controls</li>
          <li>overload, attack or reverse-engineer the service, or copy, resell or rent it without our written agreement</li>
          <li>upload viruses or harmful code</li>
        </ul>
        <p>We may suspend an account that breaks these rules, and will tell you why unless the law prevents us.</p>
      </>
    ),
  },
  {
    id: 'availability',
    title: 'Availability and support',
    body: (
      <p>
        We work to keep {business.tradingName} available at all times, but it may sometimes be unavailable for maintenance, updates or reasons outside our control.
        We plan maintenance for quiet times where we can. Support is available by phone and email during normal business hours in {business.country}.
      </p>
    ),
  },
  {
    id: 'ip',
    title: 'Our software',
    body: (
      <p>
        {business.tradingName}, its software, design and content belong to {business.registeredName}. Your subscription gives your business the right to use it
        while you subscribe; it does not transfer ownership.
      </p>
    ),
  },
  {
    id: 'liability',
    title: 'Liability',
    body: (
      <>
        <p>
          We provide {business.tradingName} with reasonable skill and care. You are responsible for checking that the figures and documents you rely on (for
          example payroll, tax and accounts) are correct for your business.
        </p>
        <p>
          As far as the law allows, we are not liable for indirect losses such as lost profits or lost business, and our total liability to you in any 12 months is
          limited to the subscription fees you paid us in that time. Nothing in these terms limits liability that cannot be limited by law.
        </p>
      </>
    ),
  },
  {
    id: 'ending',
    title: 'Ending the agreement',
    body: (
      <p>
        You can end this agreement by cancelling. We can end it with 30 days’ notice by email, or straight away if you seriously break these terms. When it ends,
        sections 6 (Your data) and 11 (Liability) continue to apply.
      </p>
    ),
  },
  {
    id: 'changes',
    title: 'Changes to these terms',
    body: (
      <p>
        We may update these terms. We will show the date of the latest version on this page, and email you about important changes before they apply. If you keep
        using {business.tradingName} after a change applies, the new terms apply.
      </p>
    ),
  },
  {
    id: 'law',
    title: 'Governing law',
    body: (
      <p>
        These terms are governed by the laws of {business.country}. If a dispute cannot be settled by talking to us first, the courts of {business.country} decide
        it.
      </p>
    ),
  },
];

/** /terms — required by PayHere on the merchant's website. */
export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="LEGAL"
      title={legalPages.terms.label}
      intro={<p>Please read these terms before you register or use {business.tradingName}. They explain what we provide, how billing works and what we each agree to.</p>}
      sections={sections}
    />
  );
}
