/**
 * Outlet cashiers and the POS hardware at their counters. Saved with each cashier (see the OutletCashier
 * model's POS_DEVICES, PRINTER_PAPERS and PRINTER_CONNECTIONS) so the outlet POS can pick a screen layout
 * and receipt width that fit the counter the cashier signs in at.
 */

export type PosDevice = 'dual_screen' | 'touch' | 'computer' | 'tablet' | 'mobile';
export type PrinterPaper = '58mm' | '80mm' | 'a4' | 'a5' | 'none';
export type PrinterConnection = 'usb' | 'bluetooth' | 'network';

export interface CashierCounter {
  counter_name: string;
  pos_device: PosDevice;
  pos_screen_size: string | null;
  printer_paper: PrinterPaper;
  printer_connection: PrinterConnection | null;
  has_barcode_scanner: boolean;
  has_cash_drawer: boolean;
  has_weighing_scale: boolean;
  pos_notes: string | null;
}

export interface OutletCashier extends CashierCounter {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  status: 'active' | 'inactive';
  /** This cashier signs in with the outlet's own login (made when the outlet was added). */
  is_outlet_login: boolean;
  created_at: string;
}

export const POS_DEVICES: { value: PosDevice; label: string; hint: string }[] = [
  { value: 'dual_screen', label: 'Dual-screen POS', hint: 'Cashier screen and a screen facing the customer' },
  { value: 'touch', label: 'Touch-screen POS', hint: 'One touch screen, no keyboard' },
  { value: 'computer', label: 'Computer', hint: 'Desktop or laptop with keyboard and mouse' },
  { value: 'tablet', label: 'Tablet', hint: 'Android tablet or iPad' },
  { value: 'mobile', label: 'Mobile phone', hint: 'Selling from a phone' },
];

export const PRINTER_PAPERS: { value: PrinterPaper; label: string }[] = [
  { value: '58mm', label: '58 mm roll' },
  { value: '80mm', label: '80 mm roll' },
  { value: 'a4', label: 'A4' },
  { value: 'a5', label: 'A5' },
  { value: 'none', label: 'No printer' },
];

export const PRINTER_CONNECTIONS: { value: PrinterConnection; label: string }[] = [
  { value: 'usb', label: 'USB cable' },
  { value: 'bluetooth', label: 'Bluetooth' },
  { value: 'network', label: 'Network (Wi-Fi or LAN)' },
];

export const deviceLabel = (value: PosDevice | null | undefined) => POS_DEVICES.find((d) => d.value === value)?.label || '';
export const paperLabel = (value: PrinterPaper | null | undefined) => PRINTER_PAPERS.find((p) => p.value === value)?.label || '';

/** Short description of a counter, e.g. "Dual-screen POS · 80 mm roll · cash drawer, scanner". */
export function counterSummary(counter: Partial<CashierCounter>): string {
  const extras = [
    counter.has_cash_drawer && 'cash drawer',
    counter.has_barcode_scanner && 'scanner',
    counter.has_weighing_scale && 'scale',
  ].filter(Boolean);
  return [deviceLabel(counter.pos_device), paperLabel(counter.printer_paper), extras.join(', ')].filter(Boolean).join(' · ');
}
