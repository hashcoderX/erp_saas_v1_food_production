import Container from '@/components/ui/Container';
import Skeleton from '@/components/ui/Skeleton';

/** Registration page placeholder: the pitch on the left, the form card on the right. */
export default function Loading() {
  return (
    <section role="status" aria-live="polite" aria-label="Loading page" className="bg-surface py-12 sm:py-16">
      <span className="sr-only">Loading…</span>
      <Container className="grid gap-10 lg:grid-cols-[1fr_1.15fr] lg:gap-16">
        <div>
          <Skeleton className="h-3 w-56 rounded-full" />
          <Skeleton className="mt-5 h-14 w-[90%]" />
          <Skeleton className="mt-3 h-14 w-[70%]" />
          <Skeleton className="mt-6 h-4 w-[85%] rounded-full" />
          <Skeleton className="mt-2 h-4 w-[65%] rounded-full" />
          <div className="mt-8 grid gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12 w-[80%]" />
            ))}
          </div>
        </div>
        <Skeleton className="h-[640px] rounded-3xl" />
      </Container>
    </section>
  );
}
