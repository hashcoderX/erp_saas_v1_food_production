import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { type LegalSection } from '@/components/legal/LegalPage';
import { business, legalPages, site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Refund Policy · ${site.name}`,
  description: 'When and how Ceylon ERP subscription charges are refunded and subscriptions cancelled.',
};

/** Refunds are for 7 days after any charge; must match what the team does (see the Terms, section "Fees and billing"). */
const sections: LegalSection[] = [
  {
    id: 'summary',
    title: 'In short',
    body: (
      <ul>
        <li>Your first 7 days are a free trial. Nothing is charged during the trial.</li>
        <li>
          If you are not happy, you can ask for a <strong>full refund of any subscription charge within 7 days</strong> of the date it was charged.
        </li>
        <li>You can cancel at any time. Cancelling stops all future charges.</li>
        <li>Duplicate or wrong charges are always refunded in full.</li>
      </ul>
    ),
  },
  {
    id: 'trial',
    title: 'Free trial',
    body: (
      <p>
        When you register, you save a card on PayHere’s secure payment page, but nothing is charged. Your free trial runs for 7 days. If you cancel before the trial
        ends, you are never charged.
      </p>
    ),
  },
  {
    id: 'refunds',
    title: 'Refunds of subscription charges',
    body: (
      <>
        <p>
          You can ask for a full refund of a subscription charge within <strong>7 days</strong> of the date it was charged, for any reason. When we refund a charge,
          the subscription is cancelled at the same time. Your data is kept as described in section 7, so you can come back or ask for a copy.
        </p>
        <p>
          After 7 days from a charge, that charge is not refunded. You can still cancel, and you will not be charged again. Your system stays available until the
          end of the period you have paid for.
        </p>
        <p>
          We refund the <strong>whole</strong> amount of a charge. We do not give part-refunds for unused days.
        </p>
      </>
    ),
  },
  {
    id: 'errors',
    title: 'Duplicate or wrong charges',
    body: (
      <p>
        If you were charged twice for the same period, charged the wrong amount, or charged after you cancelled, tell us. We will refund the wrong charge in full,
        whenever you tell us.
      </p>
    ),
  },
  {
    id: 'how',
    title: 'How to ask for a refund or cancel',
    body: (
      <>
        <p>Contact us by phone or email (details below) and give us:</p>
        <ul>
          <li>your company name and your system’s address (yourcode.ceylonerp.com)</li>
          <li>the date and amount of the charge</li>
          <li>whether you also want to cancel, or only cancel</li>
        </ul>
        <p>We confirm by email, normally within 2 working days.</p>
      </>
    ),
  },
  {
    id: 'timing',
    title: 'How the money comes back',
    body: (
      <>
        <p>
          Refunds go back to the same card that was charged, through our payment provider PayHere. A refund made on the same day as the charge is usually returned
          straight away. Otherwise it normally takes <strong>5 to 10 working days</strong> to show on your card, depending on your bank.
        </p>
        <p>If a payment was made by a method that PayHere cannot refund, we pay it back by bank transfer to an account you give us.</p>
      </>
    ),
  },
  {
    id: 'data',
    title: 'Your data after cancelling',
    body: (
      <p>
        After a subscription ends, we keep your company’s data for <strong>30 days</strong>. During that time you can restart your subscription or ask us for a
        copy of your data. After 30 days it is deleted, as described in our <Link href={legalPages.privacy.href}>Privacy Policy</Link>.
      </p>
    ),
  },
  {
    id: 'other',
    title: 'Other services',
    body: (
      <p>
        Custom ERP work, hardware and IoT installation (Smart factory), training and other services quoted separately are refunded according to the written quotation
        or agreement for that work. Hardware is covered by its manufacturer’s warranty.
      </p>
    ),
  },
];

/** /refund-policy — required by PayHere on the merchant's website. */
export default function RefundPolicyPage() {
  return (
    <LegalPage
      eyebrow="BILLING"
      title={legalPages.refund.label}
      intro={
        <p>
          How refunds and cancellations work for {business.tradingName} subscriptions. This policy is part of our{' '}
          <Link href={legalPages.terms.href} className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4">
            Terms &amp; Conditions
          </Link>
          .
        </p>
      }
      sections={sections}
    />
  );
}
