import Hero from '@/components/home/Hero';
import Solutions from '@/components/home/Solutions';
import Strategy from '@/components/home/Strategy';
import Workflow from '@/components/home/Workflow';
import Saara from '@/components/home/Saara';
import Industries from '@/components/home/Industries';
import SmartFactory from '@/components/home/SmartFactory';
import Academy from '@/components/home/Academy';
import CustomerStories from '@/components/home/CustomerStories';
import Pricing from '@/components/home/Pricing';
import FinalCta from '@/components/home/FinalCta';

export default function HomePage() {
  return (
    <>
      <Hero />
      <Solutions />
      <Strategy />
      <Workflow />
      <Saara />
      <Industries />
      <SmartFactory />
      <Academy />
      <CustomerStories />
      <Pricing />
      <FinalCta />
    </>
  );
}
