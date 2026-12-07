import type { Metadata } from 'next';
import RegisterFlow from '@/components/register/RegisterFlow';
import RegisterLayout from '@/components/register/RegisterLayout';
import { site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Setting up your system · ${site.name}`,
  robots: { index: false },
};

/** Where PayHere returns after the card is saved: follows the setup until the company's address is ready. */
export default function RegisterCompletePage() {
  return (
    <RegisterLayout>
      <RegisterFlow mode="complete" />
    </RegisterLayout>
  );
}
