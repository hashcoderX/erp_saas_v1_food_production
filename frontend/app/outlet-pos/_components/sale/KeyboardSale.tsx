'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { money, quantity, rupees } from '../format';
import type { TableControls } from './SaleScreen';
import { ServedList, TableBar } from './TableParts';
import type { CatalogItem, Sale } from './useSale';
import { lineAmount, ORDER_TYPES } from './useSale';

type Props = {
  sale: Sale;
  active: boolean; // this screen is showing and no dialog is open
  onPay: (cash: number, card: number) => Promise<boolean>;
  table: TableControls;
  onCustomer: () => void;
  onBillDiscount: () => void;
  onLineDiscount: (key: string) => void;
  onRecall: () => void;
  onNewSale: () => void;
  onNotice: (message: string) => void;
};

const isTyping = (el: Element | null) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT');

/** Desktop counters: find items by name, code or barcode, and run the whole bill from the keyboard. */
export default function KeyboardSale({ sale, active, onPay, table, onCustomer, onBillDiscount, onLineDiscount, onRecall, onNewSale, onNotice }: Props) {
  const { catalog, cart, totals } = sale;
  const [q, setQ] = useState('');
  const [hit, setHit] = useState(0);
  const [open, setOpen] = useState(false);
  const [qty, setQty] = useState('1');
  const [pending, setPending] = useState<CatalogItem | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [cash, setCash] = useState('');
  const [card, setCard] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const cashRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term || !catalog) return [];
    const starts = catalog.items.filter((i) => i.code.toLowerCase().startsWith(term) || i.name.toLowerCase().startsWith(term));
    const contains = catalog.items.filter((i) => !starts.includes(i) && (i.name.toLowerCase().includes(term) || i.code.toLowerCase().includes(term)));
    return [...starts, ...contains].slice(0, 8);
  }, [q, catalog]);

  const selectedLine = cart.lines.find((l) => l.key === selected) ?? null;
  const cashN = Number(cash) || 0;
  const cardN = Number(card) || 0;
  const paid = cashN + cardN;
  const balance = paid - totals.total;

  const addItem = useCallback(
    (item: CatalogItem, count: number) => {
      const msg = sale.add(item, count > 0 ? count : 1);
      if (msg) onNotice(msg);
      setQ('');
      setOpen(false);
      setQty('1');
      setPending(null);
      searchRef.current?.focus();
    },
    [sale, onNotice],
  );

  const pickResult = (index: number) => {
    const item = results[index];
    if (item) addItem(item, Number(qty) || 1);
  };

  const pay = useCallback(async () => {
    if (!totals.count) return;
    // Nothing typed: the customer paid the exact amount in cash.
    const exact = !cash && !card;
    const ok = await onPay(exact ? totals.total : cashN, cardN);
    if (ok) {
      setCash('');
      setCard('');
      setSelected(null);
      searchRef.current?.focus();
    }
  }, [totals.count, cash, card, cashN, cardN, totals.total, onPay]);

  // Keep a line selected (the newest) so Del and +/− work straight away.
  useEffect(() => {
    if (!cart.lines.some((l) => l.key === selected)) setSelected(cart.lines.at(-1)?.key ?? null);
  }, [cart.lines, selected]);

  useEffect(() => {
    if (active) searchRef.current?.focus();
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      const typing = isTyping(document.activeElement);
      const key = e.key;
      if (key === 'F2') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (key === 'F3') {
        e.preventDefault();
        onCustomer();
      } else if (key === 'F4') {
        e.preventDefault();
        qtyRef.current?.focus();
        qtyRef.current?.select();
      } else if (key === 'F6') {
        e.preventDefault();
        if (totals.count) onBillDiscount();
      } else if (key === 'F7') {
        e.preventDefault();
        if (table.label) {
          if (cart.lines.length && !table.sending) table.onSend();
        } else if (sale.hold()) onNotice('Bill held. Press F8 to bring it back.');
      } else if (key === 'F8') {
        e.preventDefault();
        onRecall();
      } else if (key === 'F9') {
        e.preventDefault();
        pay();
      } else if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'n') {
        e.preventDefault();
        onNewSale();
      } else if (key === 'Delete' && selected && (!typing || (document.activeElement === searchRef.current && !q))) {
        e.preventDefault();
        sale.remove(selected);
      } else if (!typing || (document.activeElement === searchRef.current && !q && !open)) {
        const idx = cart.lines.findIndex((l) => l.key === selected);
        if (key === 'ArrowDown' && cart.lines.length) {
          e.preventDefault();
          setSelected(cart.lines[Math.min(idx + 1, cart.lines.length - 1)].key);
        } else if (key === 'ArrowUp' && cart.lines.length) {
          e.preventDefault();
          setSelected(cart.lines[Math.max(idx - 1, 0)].key);
        } else if ((key === '+' || key === '-') && selectedLine && !typing) {
          e.preventDefault();
          const msg = sale.setQty(selectedLine.key, selectedLine.qty + (key === '+' ? 1 : -1));
          if (msg) onNotice(msg);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, cart.lines, totals.count, table, selected, selectedLine, q, open, sale, pay, onCustomer, onBillDiscount, onRecall, onNewSale, onNotice]);

  const balanceText =
    !cash && !card
      ? { label: 'Balance', value: 'Exact cash', tone: '' }
      : balance >= -0.004
        ? { label: 'Change', value: `Rs ${money(balance)}`, tone: 'is-good' }
        : cart.customer
          ? { label: 'On credit', value: `Rs ${money(-balance)}`, tone: 'is-warn' }
          : { label: 'Still to pay', value: `Rs ${money(-balance)}`, tone: 'is-bad' };

  return (
    <div className="ps-kb">
      <div className="ps-kb-left">
        <div className="ps-kb-find">
          <div className="ps-search">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
              <path d="M16.5 16.5 21 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <input
              ref={searchRef}
              value={q}
              placeholder={pending ? `Quantity for ${pending.name}: press F4` : 'Item name, code or scan a barcode'}
              aria-label="Find item"
              onChange={(e) => {
                setQ(e.target.value);
                setHit(0);
                setOpen(true);
              }}
              onFocus={() => q && setOpen(true)}
              onBlur={() => window.setTimeout(() => setOpen(false), 120)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setOpen(false);
                  setQ('');
                } else if (e.key === 'ArrowDown' && open && results.length) {
                  e.preventDefault();
                  setHit((h) => Math.min(h + 1, results.length - 1));
                } else if (e.key === 'ArrowUp' && open && results.length) {
                  e.preventDefault();
                  setHit((h) => Math.max(h - 1, 0));
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const term = q.trim().toLowerCase();
                  // A scanned or typed code that matches exactly is added at once.
                  const exact = catalog?.items.find((i) => i.code && i.code.toLowerCase() === term);
                  const item = exact ?? results[hit];
                  if (!item) {
                    if (term) onNotice(`Nothing matches “${q.trim()}”.`);
                    return;
                  }
                  if (e.shiftKey) {
                    setPending(item);
                    setQ('');
                    setOpen(false);
                    qtyRef.current?.focus();
                    qtyRef.current?.select();
                  } else {
                    addItem(item, Number(qty) || 1);
                  }
                }
              }}
            />
            <kbd>F2</kbd>
          </div>
          <label className="ps-kb-qty">
            <span>Qty (F4)</span>
            <input
              ref={qtyRef}
              inputMode="decimal"
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/[^0-9.]/g, ''))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (pending) addItem(pending, Number(qty) || 1);
                  else if (selectedLine) {
                    const msg = sale.setQty(selectedLine.key, Number(qty) || 1);
                    if (msg) onNotice(msg);
                    setQty('1');
                    searchRef.current?.focus();
                  } else searchRef.current?.focus();
                } else if (e.key === 'Escape') {
                  setPending(null);
                  setQty('1');
                  searchRef.current?.focus();
                }
              }}
            />
          </label>

          {open && q.trim() && (
            <div className="ps-results" role="listbox" aria-label="Matching items">
              <div className="ps-results-row is-head">
                <span>SKU</span>
                <span>Product</span>
                <span className="r">Stock</span>
                <span className="r">Price</span>
              </div>
              {results.length === 0 ? (
                <div className="ps-muted ps-pad">No items match.</div>
              ) : (
                results.map((item, i) => (
                  <div
                    key={item.id}
                    role="option"
                    aria-selected={i === hit}
                    className={`ps-results-row${i === hit ? ' is-hit' : ''}${item.available <= 0 ? ' is-out' : ''}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickResult(i);
                    }}
                    onMouseEnter={() => setHit(i)}
                  >
                    <span className="ps-code">{item.code || '—'}</span>
                    <span>{item.name}</span>
                    <span className="r ps-num">{item.available > 0 ? quantity(item.available) : 'Out'}</span>
                    <span className="r ps-num b">Rs {rupees(item.price)}</span>
                  </div>
                ))
              )}
              <div className="ps-results-help">↑ ↓ to move · Enter to add · Shift+Enter to add with quantity · Esc to close</div>
            </div>
          )}
        </div>

        <div className="ps-kb-table" role="table" aria-label="Bill">
          <div className="ps-kb-tr is-head" role="row">
            <span>#</span>
            <span>SKU</span>
            <span>Item</span>
            <span className="r">Qty</span>
            <span className="r">Price</span>
            <span className="r">Disc.</span>
            <span className="r">Amount</span>
          </div>
          <div className="ps-kb-body">
            {table.tab && (
              <div className="ps-kb-served">
                <ServedList tab={table.tab} onVoid={table.onVoid} />
                <div className="ps-new-head">New items{cart.lines.length ? '' : ' (none yet)'}</div>
              </div>
            )}
            {cart.lines.length === 0 ? (
              <p className="ps-muted ps-pad">
                {table.label ? 'Add what the table ordered next (F2), then send it to the kitchen (F7).' : 'Find an item above (F2) or scan its barcode. Press Enter to add it.'}
              </p>
            ) : (
              cart.lines.map((l, i) => (
                <div
                  key={l.key}
                  role="row"
                  aria-selected={l.key === selected}
                  className={`ps-kb-tr${l.key === selected ? ' is-sel' : ''}`}
                  onClick={() => setSelected(l.key)}
                >
                  <span className="ps-muted">{i + 1}</span>
                  <span className="ps-code">{l.item.code || '—'}</span>
                  <span>{l.item.name}</span>
                  <span className="r ps-num">{quantity(l.qty)}</span>
                  <span className="r ps-num">{money(l.item.price)}</span>
                  <button type="button" className="r ps-disc" onClick={() => onLineDiscount(l.key)} title="Discount on this line">
                    {l.discount ? `${l.discount}%` : '—'}
                  </button>
                  <span className="r ps-num b">{money(lineAmount(l))}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <aside className="ps-kb-side">
        {table.label &&
          (table.tab ? (
            <TableBar tab={table.tab} onEdit={table.onEdit} onLeave={table.onLeave} />
          ) : (
            <div className="ps-tbl-bar">
              <div>
                <strong>Table {table.label}</strong>
                <span className="ps-muted">Loading the table…</span>
              </div>
            </div>
          ))}
        <div className="ps-card">
          <button type="button" className="ps-kv" onClick={onCustomer}>
            <span>Customer (F3)</span>
            <strong>{cart.customer ? cart.customer.name : 'Walk-in'}</strong>
          </button>
          {!table.label && (
          <button
            type="button"
            className="ps-kv"
            onClick={() => {
              const i = ORDER_TYPES.findIndex((o) => o.key === cart.orderType);
              sale.setOrderType(ORDER_TYPES[(i + 1) % ORDER_TYPES.length].key);
            }}
            title="Click to change"
          >
            <span>Order type</span>
            <strong>{ORDER_TYPES.find((o) => o.key === cart.orderType)?.label}</strong>
          </button>
          )}
          {!table.label && cart.orderType === 'dine_in' && (
            <>
              <label className="ps-kv">
                <span>Table</span>
                <input className="ps-kv-input" value={cart.table} onChange={(e) => sale.setTable(e.target.value)} placeholder="No." />
              </label>
              <button type="button" className="ps-kv" onClick={table.onTables} title="Keep the bill open while the guests eat, and take the payment at the end">
                <span>Pay later?</span>
                <strong>Open a table bill (F10)</strong>
              </button>
            </>
          )}
        </div>

        {table.label && (
          <div className="ps-two">
            <button type="button" className="ps-btn is-dark" onClick={table.onSend} disabled={!cart.lines.length || table.sending}>
              {table.sending ? 'Sending…' : 'Send to kitchen (F7)'}
            </button>
            <button type="button" className="ps-btn" onClick={table.onPrintCheck} disabled={!table.tab || !totals.count}>
              Print bill
            </button>
          </div>
        )}

        <div className="ps-card">
          <div className="ps-kv">
            <span>Items / qty</span>
            <span className="ps-num">
              {totals.count} / {quantity(totals.qty)}
            </span>
          </div>
          <div className="ps-kv">
            <span>Subtotal</span>
            <span className="ps-num">Rs {money(totals.gross)}</span>
          </div>
          <div className="ps-kv">
            <span>Line discounts</span>
            <span className="ps-num">– Rs {money(totals.lineDiscounts)}</span>
          </div>
          <button type="button" className="ps-kv" onClick={onBillDiscount} disabled={!totals.count}>
            <span>Bill discount (F6)</span>
            <span className="ps-num">– Rs {money(totals.billDiscount)}</span>
          </button>
          <div className="ps-kv ps-kv-total">
            <span>Total</span>
            <strong className="ps-num">Rs {money(totals.total)}</strong>
          </div>
        </div>

        <div className="ps-card">
          <div className="ps-two">
            <label className="ps-money">
              <span>Cash</span>
              <input
                ref={cashRef}
                inputMode="decimal"
                placeholder={money(totals.total)}
                value={cash}
                onChange={(e) => setCash(e.target.value.replace(/[^0-9.]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && pay()}
              />
            </label>
            <label className="ps-money">
              <span>Card</span>
              <input
                inputMode="decimal"
                placeholder="0.00"
                value={card}
                onChange={(e) => setCard(e.target.value.replace(/[^0-9.]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && pay()}
              />
            </label>
          </div>
          <div className="ps-kv">
            <span>{balanceText.label}</span>
            <strong className={`ps-num ${balanceText.tone}`}>{balanceText.value}</strong>
          </div>
        </div>

        <button type="button" className="ps-pay-btn ps-kb-pay" onClick={pay} disabled={!totals.count || sale.paying || table.sending}>
          {sale.paying ? 'Saving…' : (
            <>
              {table.label ? 'Bill & pay' : 'Pay & print'} <small>F9</small>
            </>
          )}
        </button>
      </aside>
    </div>
  );
}
