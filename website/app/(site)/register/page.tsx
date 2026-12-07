import type { Metadata } from 'next';
import RegisterFlow from '@/components/register/RegisterFlow';
import RegisterLayout from '@/components/register/RegisterLayout';
import { register } from '@/lib/content';
import { site } from '@/lib/site';

export const metadata: Metadata = {
  title: `Register your business · ${site.name}`,
  description: register.intro,
};

/** /register — also where PayHere sends people who press Cancel on the card page (?card=cancelled). */
export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ card?: string }> }) {
  const { card } = await searchParams;

  return (
    <RegisterLayout>
      <RegisterFlow cardCancelled={card === 'cancelled'} />
    </RegisterLayout>
  );
}
