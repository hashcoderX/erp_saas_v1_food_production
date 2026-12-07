/** A shimmering placeholder block. Size and shape come from className (e.g. "h-6 w-40 rounded-full"). */
export default function Skeleton({ className = '' }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton rounded-lg ${className}`} />;
}
