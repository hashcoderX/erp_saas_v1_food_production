'use client';

import { useMemo, useState } from 'react';
import { money, rupees } from '../format';
import type { TableControls } from './SaleScreen';
import { ServedList, TableBar } from './TableParts';
import type { Sale } from './useSale';
import { lineAmount, ORDER_TYPES } from './useSale';

const TINTS = ['is-t1', 'is-t2', 'is-t3', 'is-t4', 'is-t5'];

/** Two letters for an item tile: initials of the first two words, or the first two letters. */
function initials(name: string): string {
  const words = name.replace(/[()]/g, '').split(/\s+/).filter(Boolean);
  const two = words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2);
  return two.toUpperCase();
}

type Props = {
  sale: Sale;
  onPay: () => void;
  onKot: () => void;
  table: TableControls;
  onCustomer: () => void;
  onBillDiscount: () => void;
  onNotice: (message: string) => void;
};

/** Touch counters: category chips and item tiles on the left, the order on the right. */
export default function TouchSale({ sale, onPay, onKot, table, onCustomer, onBillDiscount, onNotice }: Props) {
  const { catalog, cart, totals } = sale;
  const [category, setCategory] = useState('All');
  const [find, setFind] = useState('');

  const items = useMemo(() => {
    const all = catalog?.items ?? [];
    const q = find.trim().toLowerCase();
    return all.filter((i) => (category === 'All' || i.category === category) && (!q || i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q)));
  }, [catalog, category, find]);

  const tint = useMemo(() => {
    const map = new Map<string, string>();
    (catalog?.categories ?? []).forEach((c, i) => map.set(c, TINTS[i % TINTS.length]));
    return map;
  }, [catalog]);

  const inCart = (id: number) => cart.lines.filter((l) => l.item.id === id).reduce((s, l) => s + l.qty, 0);

  return (
    <div className="ps-touch">
      <section className="ps-touch-items" aria-label="Items">
        <div className="ps-chips" role="tablist" aria-label="Categories">
          {['All', ...(catalog?.categories ?? [])].map((c) => (
            <button type="button" key={c} role="tab" aria-selected={category === c} className="ps-chip" onClick={() => setCategory(c)}>
              {c}
            </button>
          ))}
          <input className="ps-input ps-find" type="search" placeholder="Find item" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find item" />
        </div>
        {!catalog ? (
          <div className="ps-tiles">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i} className="ps-tile pos-skel" style={{ height: 150 }} />
            ))}
          </div>
        ) : items.length === 0 ? (
          <p className="ps-muted ps-pad">
            {catalog.items.length === 0 ? 'Nothing has been sent to this outlet yet. Stock arrives through stock transfers from the ERP.' : 'No items match.'}
          </p>
        ) : (
          <div className="ps-tiles">
            {items.map((item) => {
              const left = item.available - inCart(item.id);
              const out = left <= 0;
              return (
                <button
                  type="button"
                  key={item.id}
                  className="ps-tile"
                  disabled={out}
                  onClick={() => {
                    const msg = sale.add(item);
                    if (msg) onNotice(msg);
                  }}
                >
                  <span className={`ps-tile-art ${tint.get(item.category) ?? TINTS[0]}`}>{initials(item.name)}</span>
                  <span className="ps-tile-name">{item.name}</span>
                  <span className="ps-tile-price">Rs {rupees(item.price)}</span>
                  {out ? <span className="ps-tile-stock is-out">Sold out</span> : left <= 5 ? <span className="ps-tile-stock">{left} left</span> : null}
                </button>
              );
            })}
          </div>
        )}
      </section>

      <section className="ps-order" aria-label="Order">
        <div className="ps-order-head">
          <div className="ps-order-title">
            <h2>{cart.customer ? cart.customer.name : table.label ? `Table ${table.label}` : 'New order'}</h2>
            <button type="button" className="ps-link" onClick={onCustomer}>
              {cart.customer ? 'Change customer' : 'Customer'}
            </button>
          </div>
          {table.label ? (
            table.tab ? (
              <TableBar tab={table.tab} onEdit={table.onEdit} onLeave={table.onLeave} />
            ) : (
              <div className="ps-tbl-bar">
                <div>
                  <strong>Table {table.label}</strong>
                  <span className="ps-muted">Loading the table…</span>
                </div>
              </div>
            )
          ) : (
            <>
              <div className="ps-seg ps-seg-3">
                {ORDER_TYPES.map((o) => (
                  <button type="button" key={o.key} aria-pressed={cart.orderType === o.key} onClick={() => sale.setOrderType(o.key)}>
                    {o.label}
                  </button>
                ))}
              </div>
              {cart.orderType === 'dine_in' && (
                <label className="ps-table">
                  <span>Table</span>
                  <input className="ps-input" inputMode="numeric" value={cart.table} onChange={(e) => sale.setTable(e.target.value)} placeholder="No." />
                  <button type="button" className="ps-link" onClick={table.onTables} title="Keep the bill open while the guests eat, and take the payment at the end">
                    Pay later? Open a table bill
                  </button>
                </label>
              )}
            </>
          )}
        </div>

        <div className="ps-order-lines">
          {table.tab && <ServedList tab={table.tab} onVoid={table.onVoid} />}
          {table.label && <div className="ps-new-head">New items{cart.lines.length ? '' : ' (none yet)'}</div>}
          {cart.lines.length === 0 ? (
            <p className="ps-muted ps-pad">{table.label ? 'Tap items to add what the table ordered next, then send it to the kitchen.' : 'Tap items to add them.'}</p>
          ) : (
            cart.lines.map((l) => (
              <div className="ps-oline" key={l.key}>
                <div className="ps-oline-name">
                  <strong>{l.item.name}</strong>
                  <span className="ps-muted">
                    Rs {rupees(l.item.price)} each{l.discount ? ` · ${l.discount}% off` : ''}
                  </span>
                </div>
                <div className="ps-stepper">
                  <button type="button" aria-label={`One less ${l.item.name}`} onClick={() => sale.setQty(l.key, l.qty - 1)}>
                    –
                  </button>
                  <span className="ps-num">{l.qty}</span>
                  <button
                    type="button"
                    className="is-accent"
                    aria-label={`One more ${l.item.name}`}
                    onClick={() => {
                      const msg = sale.setQty(l.key, l.qty + 1);
                      if (msg) onNotice(msg);
                    }}
                  >
                    +
                  </button>
                </div>
                <strong className="ps-num ps-oline-amt">{rupees(lineAmount(l))}</strong>
              </div>
            ))
          )}
        </div>

        <div className="ps-order-foot">
          <div className="ps-sum">
            <span>Subtotal</span>
            <span className="ps-num">Rs {money(totals.gross)}</span>
          </div>
          <button type="button" className="ps-sum ps-sum-btn" onClick={onBillDiscount} disabled={!totals.count}>
            <span>Discount</span>
            <span className="ps-num">– Rs {money(totals.lineDiscounts + totals.billDiscount)}</span>
          </button>
          <div className="ps-sum ps-sum-total">
            <span>Total</span>
            <span className="ps-num">Rs {money(totals.total)}</span>
          </div>
          {table.label ? (
            <div className="ps-two">
              <button type="button" className="ps-btn is-dark is-tall" onClick={table.onSend} disabled={!cart.lines.length || table.sending}>
                {table.sending ? 'Sending…' : 'Send to kitchen'}
              </button>
              <button type="button" className="ps-btn is-tall" onClick={table.onPrintCheck} disabled={!table.tab || !totals.count}>
                Print bill
              </button>
            </div>
          ) : (
          <div className="ps-two">
            <button type="button" className="ps-btn is-dark is-tall" onClick={onKot} disabled={!cart.lines.length}>
              KOT &amp; print
            </button>
            <button
              type="button"
              className="ps-btn is-tall"
              disabled={!cart.lines.length}
              onClick={() => {
                if (sale.hold()) onNotice('Order held. Find it under Held orders.');
              }}
            >
              Hold
            </button>
          </div>
          )}
          <button type="button" className="ps-pay-btn" onClick={onPay} disabled={!totals.count || table.sending}>
            {table.label ? 'Bill & pay' : 'Pay'} Rs {money(totals.total)}
          </button>
        </div>
      </section>
    </div>
  );
}
