/** Line icons for the smart factory services (keys from smartFactory.services.items in lib/content.ts). */
export default function ServiceIcon({ name, className = 'size-6' }: { name: string; className?: string }) {
  const common = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, className, 'aria-hidden': true };
  switch (name) {
    case 'gps':
      return (
        <svg {...common}>
          <path d="M12 21s-6-5.3-6-10a6 6 0 0 1 12 0c0 4.7-6 10-6 10Z" />
          <circle cx="12" cy="11" r="2.2" />
        </svg>
      );
    case 'climate':
      return (
        <svg {...common}>
          <path d="M10 14.5V5a2 2 0 1 1 4 0v9.5a4 4 0 1 1-4 0Z" />
          <path d="M12 9v7" />
          <path d="M18.5 4.5c.9 1.3 1.5 2.3 1.5 3a1.5 1.5 0 0 1-3 0c0-.7.6-1.7 1.5-3Z" />
        </svg>
      );
    case 'fingerprint':
      return (
        <svg {...common}>
          <path d="M6.5 7.5A7 7 0 0 1 19 12v1" />
          <path d="M5 12a7 7 0 0 1 .4-2.3" />
          <path d="M8.5 19.5A10 10 0 0 0 9 12a3 3 0 0 1 6 0c0 2.5-.3 4.8-1 7" />
          <path d="M12 12c0 3.2-.5 6-1.6 8.5" />
          <path d="M5.5 16.5c.3-1.4.5-2.9.5-4.5" />
          <path d="M17.6 17.5c.3-1.4.4-2.8.4-4.3" />
        </svg>
      );
    case 'solar':
      return (
        <svg {...common}>
          <path d="M4 14h16l-2 6H6l-2-6Z" />
          <path d="M9 14l-.7 6M15 14l.7 6M5 17h14" />
          <circle cx="12" cy="6" r="2.2" />
          <path d="M12 1.5v1M12 9.5v1M7.5 6h1M15.5 6h1M8.8 2.8l.7.7M14.5 8.5l.7.7M8.8 9.2l.7-.7M14.5 3.5l.7-.7" />
        </svg>
      );
    case 'cctv':
      return (
        <svg {...common}>
          <path d="M3 7.5 15.5 4l2 6.5L5 14 3 7.5Z" />
          <path d="M17.5 10.5 21 9.5" />
          <path d="M9 12.8 10 17H4v4" />
          <circle cx="7.5" cy="9" r="0.6" fill="currentColor" />
        </svg>
      );
    case 'lock':
      return (
        <svg {...common}>
          <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
          <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
          <circle cx="12" cy="15.5" r="1.4" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <rect x="7" y="7" width="10" height="10" rx="2" />
          <path d="M9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4" />
        </svg>
      );
  }
}
