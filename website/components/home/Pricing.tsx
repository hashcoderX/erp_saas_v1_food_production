import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Section, { SectionHeading } from '@/components/ui/Section';
import { pricing } from '@/lib/content';
import { fetchPublicPlans, formatInterval, formatPrice, type PublicPlan } from '@/lib/platform';

/**
 * Pricing: the plans offered in the platform admin (Plans & features), read from the backend on the server and
 * refreshed every minute. If the backend cannot be reached, the fixed text in lib/content.ts is shown instead.
 */
export default async function Pricing() {
  const data = await fetchPublicPlans();
  if (!data || data.plans.length === 0) return <StaticPricing />;

  const { plans, trial_days: trialDays, catalogue_size: catalogueSize } = data;
  // Highlight the plan new sign-ups start on; if none is marked, the dearest one.
  const signupPlan = plans.find((p) => p.is_default);
  const featured = signupPlan?.code ?? plans[plans.length - 1].code;
  const currencies = [...new Set(plans.map((p) => p.currency))];
  const cols = plans.length === 1 ? 'md:grid-cols-1 md:max-w-md md:mx-auto' : plans.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-2 lg:grid-cols-3';

  return (
    <Section id="pricing" tint>
      <SectionHeading eyebrow={pricing.eyebrow} title={pricing.title} />

      {trialDays > 0 && (
        <p className="mx-auto mb-6 w-fit rounded-full border border-line bg-white px-4 py-2 text-center text-sm text-ink">
          <strong>Free for {trialDays} days</strong>
          {signupPlan && <> on {signupPlan.name}</>} · your own address and your own database. Nothing is charged during the trial.
        </p>
      )}

      <div className={`grid gap-4 text-left ${cols}`}>
        {plans.map((p) => (
          <PlanCard key={p.code} plan={p} featured={p.code === featured} trialDays={trialDays} catalogueSize={catalogueSize} />
        ))}
      </div>

      {/* Guided setup stays as an optional extra under the plans. */}
      {pricing.plans
        .filter((p) => !p.featured && p.cta.href !== '/register')
        .map((p) => (
          <Card key={p.label} className="mt-4 flex flex-col gap-4 text-left md:flex-row md:items-center md:justify-between">
            <div>
              <small className="block text-xs text-muted">{p.label}</small>
              <h3 className="mt-2 text-xl font-bold tracking-[-0.02em]">{p.price}</h3>
              <p className="mt-1 text-muted">{p.text}</p>
            </div>
            <Button href={p.cta.href} variant="outline" size="sm" className="w-fit shrink-0">
              {p.cta.label}
            </Button>
          </Card>
        ))}

      <p className="mt-5 text-center text-xs text-muted">
        Prices in {currencies.join(' / ')}. No per-user fees: every plan includes unlimited users, cloud hosting, daily encrypted backups and updates.
        {trialDays > 0 && ` New companies start with a ${trialDays}-day free trial; the card saved at sign-up is charged only after it ends.`}
      </p>
    </Section>
  );
}

function PlanCard({ plan: p, featured, trialDays, catalogueSize }: { plan: PublicPlan; featured: boolean; trialDays: number; catalogueSize: number }) {
  const muted = featured ? 'text-[#d1d6d2]' : 'text-muted';
  const everything = p.features.length >= catalogueSize;

  return (
    <Card dark={featured} className="flex flex-col">
      <small className={`block text-xs uppercase tracking-wide ${muted}`}>
        {p.name}
        {featured && trialDays > 0 && ` · ${trialDays}-day free trial`}
      </small>
      <h3 className="my-4 flex flex-wrap items-baseline gap-x-2 text-3xl font-bold tracking-[-0.03em]">
        {formatPrice(p.amount, p.currency)}
        <span className={`text-base font-semibold tracking-normal ${muted}`}>{formatInterval(p.every_days)}</span>
      </h3>
      <p className={`text-sm font-semibold ${muted}`}>{everything ? 'Every module included' : `${p.features.length} of ${catalogueSize} modules`}</p>
      <ul className="mb-6 mt-3 grid gap-1.5 text-sm">
        {p.features.map((f) => (
          <li key={f} className="flex gap-2">
            <span aria-hidden className={featured ? 'font-bold text-gold' : 'font-bold text-green'}>
              ✓
            </span>
            {f}
          </li>
        ))}
      </ul>
      {/* Sign-up starts on the default plan; other plans are set up with the team. */}
      {p.is_default ? (
        <Button href="/register" variant={featured ? 'primary' : 'outline'} size="sm" className="mt-auto w-fit">
          {trialDays > 0 ? 'Start free trial' : 'Get started'}
        </Button>
      ) : (
        <Button href="/#demo" variant={featured ? 'primary' : 'outline'} size="sm" className="mt-auto w-fit">
          Choose {p.name}
        </Button>
      )}
    </Card>
  );
}

/** The fixed pricing text, used when the plans cannot be loaded. */
function StaticPricing() {
  return (
    <Section id="pricing" tint>
      <SectionHeading eyebrow={pricing.eyebrow} title={pricing.title} />
      <div className="grid gap-4 text-left md:grid-cols-3">
        {pricing.plans.map((p) => (
          <Card key={p.label} dark={p.featured} className="flex flex-col">
            <small className={`block text-xs ${p.featured ? 'text-[#d1d6d2]' : 'text-muted'}`}>{p.label}</small>
            <h3 className="my-4 flex flex-wrap items-baseline gap-x-2 text-3xl font-bold tracking-[-0.03em]">
              {p.price}
              {p.unit && <span className={`text-base font-semibold tracking-normal ${p.featured ? 'text-[#d1d6d2]' : 'text-muted'}`}>{p.unit}</span>}
            </h3>
            <p className={`mb-6 ${p.featured ? 'text-[#d1d6d2]' : 'text-muted'}`}>{p.text}</p>
            <Button href={p.cta.href} variant={p.featured ? 'primary' : 'outline'} size="sm" className="mt-auto w-fit">
              {p.cta.label}
            </Button>
          </Card>
        ))}
      </div>
      <p className="mt-5 text-center text-xs text-muted">{pricing.fine}</p>
    </Section>
  );
}
