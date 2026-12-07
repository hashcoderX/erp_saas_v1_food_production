import { academy } from '@/lib/content';
import { site } from '@/lib/site';

/** A sample of the training certificate (an illustration, not a real certificate). */
export default function Certificate() {
  const c = academy.certificate.sample;
  return (
    <figure className="certificate-tilt relative mx-auto w-full max-w-[560px]" aria-label="Sample certificate">
      <div aria-hidden="true" className="absolute -inset-4 -z-10 rounded-[2rem] bg-[radial-gradient(closest-side,rgba(245,181,37,0.35),transparent)] blur-2xl" />
      <div className="rounded-2xl bg-white p-3 shadow-[0_40px_80px_-40px_rgba(32,35,34,0.5)]">
        <div className="relative overflow-hidden rounded-xl border-2 border-gold/70 px-6 py-8 text-center sm:px-10 sm:py-10">
          <div aria-hidden="true" className="pointer-events-none absolute inset-1.5 rounded-lg border border-gold/40" />
          <p className="text-[11px] font-extrabold tracking-[0.3em] text-gold-ink">{site.name.toUpperCase()} ACADEMY</p>
          <p className="mt-3 font-serif text-2xl text-ink italic sm:text-3xl">{c.heading}</p>
          <p className="mt-4 text-xs text-muted">{c.line}</p>
          <p className="mx-auto mt-2 w-fit border-b border-line px-6 pb-1 font-serif text-3xl text-ink sm:text-4xl">{c.name}</p>
          <p className="mx-auto mt-3 max-w-[340px] text-sm text-muted">{c.course}</p>
          <div className="mt-8 flex items-end justify-between gap-4 text-left text-[11px] text-muted">
            <div>
              <span className="block w-28 border-b border-ink/40 pb-1 font-serif text-base text-ink italic">Signature</span>
              <span className="mt-1 block">{c.signer}</span>
            </div>
            <span aria-hidden="true" className="grid size-16 place-items-center rounded-full bg-gold text-center text-[9px] leading-tight font-extrabold tracking-wider text-ink shadow-[inset_0_0_0_3px_rgba(255,255,255,0.6)]">
              CERTIFIED
              <br />★
            </span>
            <div className="text-right">
              <span className="block w-28 border-b border-ink/40 pb-1 text-base text-ink">&nbsp;</span>
              <span className="mt-1 block">Date</span>
            </div>
          </div>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-muted">Sample. Your certificate shows your own name and details.</figcaption>
    </figure>
  );
}
