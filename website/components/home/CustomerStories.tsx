import Card from '@/components/ui/Card';
import Section, { SectionHeading } from '@/components/ui/Section';
import { customerStories, type CustomerStory } from '@/lib/content';
import { getCustomerStories } from '@/lib/stories';

/** Company logo if there is one, otherwise the company's initials in a gold circle. */
function CompanyMark({ story, size = 48 }: { story: CustomerStory; size?: number }) {
  if (story.logo) {
    // Uploaded logos come from the platform API (another address), so a plain <img> rather than next/image.
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={story.logo} alt="" width={size} height={size} loading="lazy" className="shrink-0 rounded-full border border-line bg-white object-contain p-1" style={{ width: size, height: size }} />;
  }
  const initials = story.company
    .replace(/\(.*?\)/g, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <span aria-hidden="true" style={{ width: size, height: size }} className="grid shrink-0 place-items-center rounded-full bg-gold-soft text-sm font-extrabold text-gold-ink ring-1 ring-gold-ring">
      {initials}
    </span>
  );
}

function Person({ story }: { story: CustomerStory }) {
  return (
    <figcaption className="flex items-center gap-3">
      <CompanyMark story={story} />
      <span className="grid leading-tight">
        <strong className="text-ink">{story.person}</strong>
        <span className="text-sm text-muted">
          {[story.role, story.company].filter(Boolean).join(', ')}
        </span>
      </span>
    </figcaption>
  );
}

function Tags({ story }: { story: CustomerStory }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="rounded-full bg-green-soft px-3 py-1 font-semibold text-green">{story.industry}</span>
      {story.place && <span className="text-muted">{story.place}</span>}
      {story.sample && <span className="rounded-full border border-dashed border-faint px-2.5 py-0.5 text-[11px] text-muted">Sample story</span>}
    </div>
  );
}

/** Home: customer stories published in Admin › Customers (see lib/stories.ts). Hidden while there are none. */
export default async function CustomerStories() {
  const stories = await getCustomerStories();
  const [featured, ...rest] = stories;
  if (!featured) return null; // nothing published yet

  const hasSamples = stories.some((s) => s.sample);

  return (
    <Section id="customers" className="border-t border-line">
      <SectionHeading eyebrow={customerStories.eyebrow} title={<>{customerStories.title[0]}<br />{customerStories.title[1]}</>} intro={customerStories.intro} />

      <Card className="mt-10 text-left">
        <div className="grid gap-8 lg:grid-cols-[1.5fr_1fr] lg:gap-12">
          <figure className="grid content-between gap-7">
            <div className="grid gap-5">
              <Tags story={featured} />
              <blockquote className="relative text-[clamp(22px,2.4vw,32px)] leading-snug font-semibold tracking-[-0.03em] text-ink">
                <span aria-hidden="true" className="absolute -top-2 -left-1 font-serif text-[2.6em] leading-none text-gold/40 select-none">
                  “
                </span>
                <p className="relative pt-6">{featured.quote}</p>
              </blockquote>
            </div>
            <Person story={featured} />
          </figure>

          {featured.results && featured.results.length > 0 && (
            <dl className="grid content-center gap-3 rounded-2xl bg-surface p-5 sm:p-6">
              {featured.results.map((r) => (
                <div key={r.value + r.label} className="grid gap-0.5 border-b border-line pb-3 last:border-0 last:pb-0">
                  <dt className="text-2xl font-bold tracking-[-0.03em] text-green">{r.value}</dt>
                  <dd className="text-sm text-muted">{r.label}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </Card>

      {rest.length > 0 && (
        <div className="mt-4 grid gap-4 text-left md:grid-cols-2 xl:grid-cols-3">
          {rest.map((story) => (
            <Card key={story.id ?? story.company} className="transition hover:-translate-y-0.5 hover:border-faint">
              <figure className="grid h-full content-between gap-6">
                <div className="grid gap-4">
                  <Tags story={story} />
                  <blockquote className="text-lg leading-relaxed text-ink">
                    <p>“{story.quote}”</p>
                  </blockquote>
                </div>
                <Person story={story} />
              </figure>
            </Card>
          ))}
        </div>
      )}

      <p className="mt-8 text-center text-muted">
        {customerStories.share.text}{' '}
        <a href={customerStories.share.href} className="font-semibold text-ink underline decoration-gold decoration-2 underline-offset-4 hover:text-green">
          {customerStories.share.label} ↗
        </a>
      </p>
      {hasSamples && <p className="mt-3 text-center text-xs text-faint">{customerStories.sampleNote}</p>}
    </Section>
  );
}
