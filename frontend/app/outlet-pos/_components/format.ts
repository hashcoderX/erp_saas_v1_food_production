const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "Sunday, 06.12.26" */
export function formatHeadingDate(d: Date): string {
  return `${DAYS[d.getDay()]}, ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(-2)}`;
}

/** "SUN 06.12.26 · 14:30" */
export function formatClock(d: Date): string {
  return `${DAYS[d.getDay()].slice(0, 3).toUpperCase()} ${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(-2)} · ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "14:30" from a server timestamp ("2026-12-06 14:30:00" or ISO). */
export function formatTime(value: string | null | undefined): string {
  if (!value) return '—';
  const m = /(\d{2}):(\d{2})/.exec(value.includes('T') ? value.split('T')[1] : value.split(' ')[1] || '');
  return m ? `${m[1]}:${m[2]}` : '—';
}

/** "06 Dec, 14:30" for search results that may be from another day. */
export function formatDayTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value.replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return value;
  return `${pad(d.getDate())} ${d.toLocaleString('en-GB', { month: 'short' })}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 12,450.00 */
export function money(value: number): string {
  return (Number(value) || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Whole rupees, 12,450 */
export function rupees(value: number): string {
  return Math.round(Number(value) || 0).toLocaleString('en-LK');
}

/** Short figure for chart labels: 950, 1.2k, 12k, 1.4M */
export function shortAmount(value: number): string {
  const v = Number(value) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 10_000) return `${Math.round(v / 1000)}k`;
  if (v >= 1_000) return `${(v / 1000).toFixed(1)}k`;
  return String(Math.round(v));
}

export function quantity(value: number): string {
  const v = Number(value) || 0;
  return Number.isInteger(v) ? v.toLocaleString('en-LK') : v.toLocaleString('en-LK', { maximumFractionDigits: 2 });
}

/** "+12%", "−8%", "new" or "no change" against the comparison period. */
export function trend(value: number, previous: number): { text: string; dir: 'up' | 'down' | 'flat' } {
  const v = Number(value) || 0;
  const p = Number(previous) || 0;
  if (p === 0) return v === 0 ? { text: 'No change', dir: 'flat' } : { text: 'New', dir: 'up' };
  const pct = Math.round(((v - p) / p) * 100);
  if (pct === 0) return { text: 'No change', dir: 'flat' };
  return pct > 0 ? { text: `+${pct}%`, dir: 'up' } : { text: `−${Math.abs(pct)}%`, dir: 'down' };
}

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Card',
  bank: 'Bank transfer',
  online: 'Online',
  voucher: 'Voucher',
  cheque: 'Cheque',
  credit: 'On credit',
};

export function paymentLabel(type: string): string {
  return PAYMENT_LABELS[type] || (type ? type.charAt(0).toUpperCase() + type.slice(1) : 'Other');
}

/** Same order as the design: ink first, accent, then greys. */
const PAYMENT_COLOURS: Record<string, string> = {
  cash: '#111110',
  card: '#C43D00',
  online: '#55554F',
  bank: '#8C8C86',
  voucher: '#B9B9B2',
  cheque: '#D6D6D0',
  credit: '#F7F7F4',
};

export function paymentColour(type: string): string {
  return PAYMENT_COLOURS[type] || '#D6D6D0';
}

const DEVICE_LABELS: Record<string, string> = {
  touch: 'Touch',
  dual_screen: 'Dual screen',
  desktop: 'Desktop',
  computer: 'Desktop',
  laptop: 'Laptop',
  tablet: 'Tablet',
  mobile: 'Phone',
  phone: 'Phone',
};

export function deviceLabel(value: string | null | undefined): string {
  if (!value) return 'Device not set';
  return DEVICE_LABELS[value] || value.replace(/_/g, ' ');
}

export const COUNTER_STATE_LABELS: Record<string, string> = {
  selling: 'Selling',
  online: 'Online',
  offline: 'Offline',
  off: 'Switched off',
};

/** "14:30" from a Date on this machine. */
export function hhmm(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
