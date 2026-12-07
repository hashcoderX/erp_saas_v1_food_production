import Container from '@/components/ui/Container';
import Skeleton from '@/components/ui/Skeleton';

/** Shown while a page loads: the same shapes as the home page, shimmering, so nothing jumps when it arrives. */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-label="Loading page">
      <span className="sr-only">Loading…</span>
      <Container className="pt-11 sm:pt-[74px]">
        <div className="flex flex-col items-center">
          <Skeleton className="h-3 w-64 rounded-full" />
          <Skeleton className="mt-6 h-14 w-[min(640px,90%)] sm:h-20" />
          <Skeleton className="mt-3 h-14 w-[min(520px,75%)] sm:h-20" />
          <Skeleton className="mt-6 h-4 w-[min(600px,90%)] rounded-full" />
          <Skeleton className="mt-2 h-4 w-[min(480px,70%)] rounded-full" />
          <div className="mt-7 flex gap-3">
            <Skeleton className="h-12 w-40 rounded-full" />
            <Skeleton className="h-12 w-36 rounded-full" />
          </div>
          <Skeleton className="mt-8 aspect-[1000/482] w-full max-w-[1200px] rounded-3xl" />
        </div>
      </Container>

      <Container className="py-16 sm:py-[90px]">
        <div className="flex flex-col items-center">
          <Skeleton className="h-3 w-48 rounded-full" />
          <Skeleton className="mt-5 h-12 w-[min(560px,85%)]" />
        </div>
        <div className="mt-10 grid gap-4 md:grid-cols-2">
          <Skeleton className="h-[420px] rounded-3xl md:row-span-2" />
          <Skeleton className="h-[200px] rounded-3xl" />
          <Skeleton className="h-[200px] rounded-3xl" />
          <Skeleton className="h-[160px] rounded-3xl md:col-span-2" />
        </div>
      </Container>
    </div>
  );
}
