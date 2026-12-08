import type { Metadata } from 'next';
import Link from 'next/link';
import LegalPage, { type LegalSection } from '@/components/legal/LegalPage';
import { business, legalPages, site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Privacy Policy · ${site.name}`,
  description: 'What personal information Ceylon ERP collects, why, who it is shared with, how long it is kept and your rights.',
};

/** Keep in step with what the website and the ERP actually collect (lib/platform.ts, lib/chat.ts, lib/academy.ts, lib/customErp.ts). */
const sections: LegalSection[] = [
  {
    id: 'who',
    title: 'Who we are',
    body: (
      <p>
        {business.tradingName} is provided by {business.registeredName}, {business.country}. We decide how the personal information described here is used. We
        follow the Personal Data Protection Act, No. 9 of 2022, of {business.country}.
      </p>
    ),
  },
  {
    id: 'collect',
    title: 'What we collect',
    body: (
      <>
        <h3>When you register a business</h3>
        <p>Your company name and industry, your name, email address and phone number, and the password you choose (stored only in scrambled, hashed form).</p>
        <h3>When you save a card</h3>
        <p>
          Your card is entered on the secure page of our payment provider, PayHere. We never see or store your full card number. We receive and keep only what we
          need to charge your subscription: a payment token from PayHere, the card type, the last four digits and the expiry date.
        </p>
        <h3>When you contact us</h3>
        <p>
          Your name, email and what you write to us, from the website chat, the Custom ERP request form, the Academy registration form (which can also include your
          city, education, experience and a link to your CV) and the supplier registration form.
        </p>
        <h3>Your business records</h3>
        <p>
          The records you and your staff enter into your {business.tradingName} system, such as employees, customers, suppliers, sales and accounts. We hold these
          on your behalf and use them only to run and support your system.
        </p>
        <h3>Technical information</h3>
        <p>Like most websites, our servers record basic technical details such as your IP address, browser and the time of each request, to keep the service secure.</p>
      </>
    ),
  },
  {
    id: 'use',
    title: 'How we use it',
    body: (
      <ul>
        <li>to set up and run your {business.tradingName} system and sign you in</li>
        <li>to charge your subscription and send receipts and billing emails</li>
        <li>to answer your questions and requests, and to give support</li>
        <li>to keep the service secure and to prevent fraud and misuse</li>
        <li>to tell you about important changes to the service or these policies</li>
      </ul>
    ),
  },
  {
    id: 'share',
    title: 'Who we share it with',
    body: (
      <>
        <p>We never sell your information. We share it only with the services we need to provide {business.tradingName}:</p>
        <ul>
          <li>
            <strong>PayHere</strong>, our payment provider, to save your card and take payments.
          </li>
          <li>
            <strong>Our hosting and email providers</strong>, to run the service, store backups and send emails.
          </li>
          <li>
            <strong>Our AI provider (Anthropic)</strong>, only when someone in your business uses the SaaraAI assistant: the question, and the records the assistant
            looks up to answer it, are sent to write the answer. National ID numbers, bank account numbers and passwords are never sent.
          </li>
          <li>
            <strong>YouTube</strong>, only if you press play on a training video on our Learn page. The player loads from youtube-nocookie.com at that moment.
          </li>
        </ul>
        <p>We may also share information when the law requires it.</p>
      </>
    ),
  },
  {
    id: 'browser',
    title: 'Cookies and browser storage',
    body: (
      <p>
        We do not use advertising or tracking cookies. The website stores small items in your browser only to make things work: your chat with us (so it is there
        when you come back) and your registration progress (only until you close the tab). The {business.tradingName} system stores your sign-in in your browser.
      </p>
    ),
  },
  {
    id: 'keep',
    title: 'How long we keep it',
    body: (
      <ul>
        <li>Your account and business records: while you subscribe, and for 30 days after your subscription ends, so you can return or ask for a copy. Then they are deleted.</li>
        <li>Deleted data leaves our backups as the backups are replaced in the normal backup cycle.</li>
        <li>Billing records: as long as the law requires us to keep financial records.</li>
        <li>Messages and requests you send us: as long as we need them to answer and follow up.</li>
      </ul>
    ),
  },
  {
    id: 'security',
    title: 'How we protect it',
    body: (
      <p>
        Each business has its own database. Connections use encryption (HTTPS), passwords are hashed, sign-ins are protected against guessing and idle sign-ins
        expire, and backups are encrypted. Only people who need to, to support you, can reach your data.
      </p>
    ),
  },
  {
    id: 'rights',
    title: 'Your rights',
    body: (
      <>
        <p>You can ask us to:</p>
        <ul>
          <li>tell you what personal information we hold about you, and give you a copy</li>
          <li>correct information that is wrong</li>
          <li>delete your information, where we do not have to keep it by law</li>
          <li>stop using it for a purpose you object to</li>
        </ul>
        <p>Contact us using the details below. We reply within 30 days. If you are not satisfied, you can complain to the Data Protection Authority of {business.country}.</p>
      </>
    ),
  },
  {
    id: 'children',
    title: 'Children',
    body: <p>{business.tradingName} is a business service and is not meant for children under 18. We do not knowingly collect their information.</p>,
  },
  {
    id: 'changes',
    title: 'Changes to this policy',
    body: <p>We may update this policy. The date at the top shows the latest version, and we will email customers about important changes.</p>,
  },
];

/** /privacy-policy — required by PayHere on the merchant's website. */
export default function PrivacyPolicyPage() {
  return (
    <LegalPage
      eyebrow="LEGAL"
      title={legalPages.privacy.label}
      intro={
        <p>
          What personal information we collect, why, who we share it with and your rights. See also our{' '}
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
