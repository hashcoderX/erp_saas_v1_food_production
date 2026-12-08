import LoadingImage from '@/components/ui/LoadingImage';
import RoadmapList from '@/components/home/RoadmapList';
import Button from '@/components/ui/Button';
import Container from '@/components/ui/Container';
import { Eyebrow } from '@/components/ui/Section';
import DraggableStatement from '@/components/home/DraggableStatement';
import TiltHeading from '@/components/home/TiltHeading';
import Brochure from '@/components/brochure/Brochure';
import { hero } from '@/lib/content';

export default function Hero() {
  // Words in each headline line, for the order in which they rise.
  const firstLine = hero.titleLines[0].split(' ').length;
  const secondLine = hero.titleLines[1].split(' ').length;

  return (
    <section className="pt-11 text-center sm:pt-[74px]">
      <Container>
        {/* Wide screens (2xl): vision | headline | mission. Smaller screens: headline first, then vision and mission side by side. */}
        <div className="grid items-center justify-items-center gap-4 pb-8 sm:grid-cols-2 2xl:grid-cols-[1fr_auto_1fr] 2xl:gap-10 2xl:pb-4">
          <div className="sm:col-span-2 2xl:order-2 2xl:col-span-1">
            <Eyebrow>{hero.eyebrow}</Eyebrow>
            {/* Smaller on wide screens, where the vision and mission cards sit beside the headline. */}
            <TiltHeading className="my-5 text-[clamp(48px,8vw,100px)] leading-[1.02] font-bold tracking-[-0.075em] text-ink 2xl:text-[clamp(72px,5.1vw,96px)]">
              {/* Each word rises in turn; "AI" then shimmers with its sparkle, and the accent word loops its sheen and underline (see globals.css). */}
              {hero.titleLines[0].split(' ').map((word, i) => (
                <span key={word} className="hero-word" style={{ '--delay': `${i * 120}ms` } as React.CSSProperties}>
                  {word}&nbsp;
                </span>
              ))}
              <span className="hero-word" style={{ '--delay': `${firstLine * 120}ms` } as React.CSSProperties}>
                <span className="hero-ai">{hero.titleAi}</span>.
              </span>
              <br />
              {hero.titleLines[1].split(' ').map((word, i) => (
                <span key={word} className="hero-word" style={{ '--delay': `${(firstLine + 1 + i) * 120}ms` } as React.CSSProperties}>
                  {word}&nbsp;
                </span>
              ))}
              <em className="hero-accent not-italic" style={{ '--delay': `${(firstLine + 1 + secondLine) * 120}ms` } as React.CSSProperties}>
                {hero.titleAccent}
              </em>
            </TiltHeading>
            <p className="mx-auto my-4 max-w-[650px] text-lg text-muted">{hero.intro}</p>
            <div className="my-6 flex flex-wrap justify-center gap-3">
              <Button href={hero.primary.href}>{hero.primary.label}</Button>
              <Button href={hero.secondary.href} variant="outline">
                {hero.secondary.label}
              </Button>
              <Button href={hero.custom.href} variant="dark" className="group">
                <svg viewBox="0 0 24 24" className="size-4 text-gold transition-transform duration-500 group-hover:rotate-90" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="3" />
                  <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
                </svg>
                {hero.custom.label}
              </Button>
            </div>
            <Brochure variant="hero" />
          </div>
          <DraggableStatement kind="vision" label={hero.vision.label} text={hero.vision.text} className="sm:justify-self-end 2xl:order-1" />
          <DraggableStatement kind="mission" label={hero.mission.label} text={hero.mission.text} className="sm:justify-self-start 2xl:order-3" />
        </div>
        {/* Growth roadmap: the picture, fitted to the screen, from tablets up; on phones the same stages as a readable list. */}
        <div className="hero-roadmap mx-auto mb-10 w-full max-w-[1200px] sm:mb-14">
          <div className="hidden md:block">
            <LoadingImage
              src={hero.roadmap.src}
              alt={hero.roadmap.alt}
              width={hero.roadmap.width}
              height={hero.roadmap.height}
              priority
              className="aspect-[1440/650] w-full max-w-full rounded-[28px] shadow-[0_30px_60px_-40px_rgba(22,62,44,0.45)] ring-1 ring-line transition duration-500 hover:-translate-y-1 hover:shadow-[0_40px_70px_-40px_rgba(22,62,44,0.55)]"
            />
          </div>
          <div className="md:hidden">
            <RoadmapList />
          </div>
        </div>
        <div className="flex flex-wrap justify-center gap-4 border-y border-line py-5 text-[13px] text-muted sm:justify-around">
          {hero.strip.map((s) => (
            <span key={s}>{s}</span>
          ))}
        </div>
      </Container>
    </section>
  );
}
