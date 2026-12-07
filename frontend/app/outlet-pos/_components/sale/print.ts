import type { Line, OrderType, Receipt, TableTab } from './useSale';
import { ORDER_TYPES } from './useSale';

/**
 * Prints through a hidden frame, so the POS page never navigates or reloads. The layout follows the
 * counter's printer: 58 mm and 80 mm receipt rolls, or an A4/A5 page. 'none' means the counter has no printer.
 */

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
const amt = (n: number) => (Number(n) || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: number) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3))));
const when = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return Number.isNaN(d.getTime()) ? iso : `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
const orderLabel = (t: OrderType | null) => ORDER_TYPES.find((o) => o.key === t)?.label ?? '';

function pageCss(paper: string | null | undefined): string {
  const roll = paper === '58mm' ? 48 : paper === '80mm' || !paper ? 72 : 0;
  const size = roll ? `@page { size: ${paper === '58mm' ? 58 : 80}mm auto; margin: 3mm; }` : `@page { size: ${paper === 'a5' ? 'A5' : 'A4'}; margin: 14mm; }`;
  return `${size}
    * { box-sizing: border-box; }
    body { margin: 0; font: ${roll === 48 ? 10 : 11.5}px/1.35 ui-monospace, 'Courier New', monospace; color: #000; ${roll ? `width: ${roll}mm;` : 'max-width: 150mm;'} }
    h1 { font-size: 1.35em; margin: 0 0 2px; text-align: center; }
    .c { text-align: center; } .r { text-align: right; } .b { font-weight: 700; }
    .rule { border-top: 1px dashed #000; margin: 6px 0; }
    table { width: 100%; border-collapse: collapse; }
    td { padding: 1px 0; vertical-align: top; }
    .big { font-size: 1.35em; font-weight: 700; }
    .kot-item td { font-size: 1.3em; font-weight: 700; padding: 3px 0; }`;
}

function printHtml(title: string, css: string, body: string) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  if (!doc) return;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`);
  doc.close();
  const go = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60_000);
  };
  // Give the frame a moment to lay out before printing.
  window.setTimeout(go, 150);
}

export function printReceipt(r: Receipt, paper: string | null | undefined) {
  if (paper === 'none') return;
  const rows = r.items
    .map(
      (i) => `<tr><td colspan="3">${esc(i.name)}</td></tr>
        <tr><td>${qty(i.quantity)} x ${amt(i.price)}${i.discount > 0 ? ` <small>(-${amt(i.discount)})</small>` : ''}</td><td></td><td class="r">${amt(i.amount)}</td></tr>`,
    )
    .join('');
  const pay = [
    r.cash > 0 ? `<tr><td>Cash</td><td class="r">${amt(r.tendered || r.cash)}</td></tr>` : '',
    r.card > 0 ? `<tr><td>Card</td><td class="r">${amt(r.card)}</td></tr>` : '',
    r.change > 0 ? `<tr><td class="b">Change</td><td class="r b">${amt(r.change)}</td></tr>` : '',
    r.credit > 0 ? `<tr><td class="b">On credit</td><td class="r b">${amt(r.credit)}</td></tr>` : '',
  ].join('');
  const body = `
    <h1>${esc(r.outlet.name)}</h1>
    ${r.outlet.address ? `<div class="c">${esc(r.outlet.address)}</div>` : ''}
    ${r.outlet.phone ? `<div class="c">Tel ${esc(r.outlet.phone)}</div>` : ''}
    <div class="rule"></div>
    <div>Bill ${esc(r.number)}</div>
    <div>${when(r.sold_at)}${r.order_type ? ` · ${orderLabel(r.order_type)}` : ''}</div>
    <div>${[r.counter, r.cashier].filter(Boolean).map(esc).join(' · ')}</div>
    ${r.customer && r.customer !== 'Walk-in' ? `<div>Customer: ${esc(r.customer)}</div>` : ''}
    <div class="rule"></div>
    <table>${rows}</table>
    <div class="rule"></div>
    <table>
      ${r.bill_discount > 0 ? `<tr><td>Subtotal</td><td class="r">${amt(r.subtotal)}</td></tr><tr><td>Bill discount</td><td class="r">-${amt(r.bill_discount)}</td></tr>` : ''}
      <tr class="big"><td>TOTAL</td><td class="r">Rs ${amt(r.total)}</td></tr>
      ${pay}
    </table>
    ${r.points > 0 ? `<div class="rule"></div><div class="c">Points earned: ${amt(r.points)}</div>` : ''}
    <div class="rule"></div>
    <div class="c">Thank you, come again!</div>`;
  printHtml(`Bill ${r.number}`, pageCss(paper), body);
}

/** Kitchen order ticket: items and quantities only, large, no prices. */
export function printKitchenTicket(
  o: { outletName: string; counter: string | null; orderType: OrderType; table: string; lines: Line[]; label: string; round?: number },
  paper: string | null | undefined,
) {
  if (paper === 'none') return;
  const rows = o.lines.map((l) => `<tr class="kot-item"><td style="width:3em">${qty(l.qty)} x</td><td>${esc(l.item.name)}</td></tr>`).join('');
  const body = `
    <h1>KITCHEN</h1>
    <div class="c">${esc(o.outletName)}${o.counter ? ` · ${esc(o.counter)}` : ''}</div>
    <div class="rule"></div>
    <div class="big">${esc(orderLabel(o.orderType))}${o.orderType === 'dine_in' && o.table.trim() ? ` · Table ${esc(o.table.trim())}` : ''}${o.round ? ` · Round ${o.round}` : ''}</div>
    <div>${esc(o.label)} · ${when(new Date().toISOString())}</div>
    <div class="rule"></div>
    <table>${rows}</table>
    <div class="rule"></div>`;
  printHtml('Kitchen ticket', pageCss(paper), body);
}

/** The table's bill before payment (guest check): everything served so far, removed items left out. */
export function printGuestCheck(
  o: { outlet: { name: string; address: string | null; phone: string | null }; tab: TableTab; billDiscount: number; total: number },
  paper: string | null | undefined,
) {
  if (paper === 'none') return;
  const byItem = new Map<number, { name: string; qty: number; price: number }>();
  o.tab.lines
    .filter((l) => !l.voided)
    .forEach((l) => {
      const row = byItem.get(l.item_id) ?? { name: l.name, qty: 0, price: l.price };
      row.qty += l.quantity;
      byItem.set(l.item_id, row);
    });
  const items = [...byItem.values()];
  const rows = items
    .map((i) => `<tr><td colspan="3">${esc(i.name)}</td></tr><tr><td>${qty(i.qty)} x ${amt(i.price)}</td><td></td><td class="r">${amt(i.qty * i.price)}</td></tr>`)
    .join('');
  const subtotal = items.reduce((s, i) => s + i.qty * i.price, 0);
  const body = `
    <h1>${esc(o.outlet.name)}</h1>
    ${o.outlet.address ? `<div class="c">${esc(o.outlet.address)}</div>` : ''}
    ${o.outlet.phone ? `<div class="c">Tel ${esc(o.outlet.phone)}</div>` : ''}
    <div class="rule"></div>
    <div class="big">Table ${esc(o.tab.table)}${o.tab.guests ? ` · ${o.tab.guests} guests` : ''}</div>
    <div>${when(new Date().toISOString())}${o.tab.customer_name ? ` · ${esc(o.tab.customer_name)}` : ''}</div>
    <div class="rule"></div>
    <table>${rows}</table>
    <div class="rule"></div>
    <table>
      ${o.billDiscount > 0 ? `<tr><td>Subtotal</td><td class="r">${amt(subtotal)}</td></tr><tr><td>Discount</td><td class="r">-${amt(o.billDiscount)}</td></tr>` : ''}
      <tr class="big"><td>TO PAY</td><td class="r">Rs ${amt(o.total)}</td></tr>
    </table>
    <div class="rule"></div>
    <div class="c">This is not a receipt. Please pay at the counter.</div>`;
  printHtml(`Table ${o.tab.table} bill`, pageCss(paper), body);
}
