'use client';

import { useCallback, useEffect, useState } from 'react';
import { money } from '../format';
import type { PosSession } from '../types';
import KeyboardSale from './KeyboardSale';
import { printGuestCheck, printKitchenTicket, printReceipt } from './print';
import { CustomerDialog, DiscountDialog, DrawerGate, PayDialog, RecallDialog } from './SaleDialogs';
import { TableEditDialog, TablesDialog, VoidDialog } from './TableParts';
import TouchSale from './TouchSale';
import type { Receipt, TabLine, TableTab } from './useSale';
import { lineAmount, useSale } from './useSale';

type Mode = 'touch' | 'keyboard';
const MODE_KEY = 'pos_sale_mode';
const TOUCH_DEVICES = ['touch', 'dual_screen', 'tablet', 'mobile'];

/** The counter's machine decides the layout; a cashier can switch it for this machine. */
function startingMode(session: PosSession): Mode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    if (saved === 'touch' || saved === 'keyboard') return saved;
  } catch {
    /* ignore */
  }
  const device = session.counter?.pos_device;
  if (device) return TOUCH_DEVICES.includes(device) ? 'touch' : 'keyboard';
  return typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'touch' : 'keyboard';
}

type DialogState =
  | null
  | { kind: 'customer' }
  | { kind: 'recall' }
  | { kind: 'bill-discount' }
  | { kind: 'line-discount'; key: string }
  | { kind: 'pay' }
  | { kind: 'new-sale' }
  | { kind: 'tables' }
  | { kind: 'table-edit' }
  | { kind: 'void'; line: TabLine };

/** What the order panels need to show and run a table's bill. */
export type TableControls = {
  tab: TableTab | null;
  label: string | null; // the table on screen, even before its details have loaded
  sending: boolean;
  onSend: () => void;
  onPrintCheck: () => void;
  onEdit: () => void;
  onLeave: () => void;
  onVoid: (line: TabLine) => void;
  onTables: () => void;
};

const SHORTCUTS: [string, string][] = [
  ['F2', 'Search'],
  ['F3', 'Customer'],
  ['F4', 'Qty'],
  ['F6', 'Discount'],
  ['F7', 'Hold / Send to table'],
  ['F8', 'Recall'],
  ['F9', 'Pay'],
  ['F10', 'Tables'],
  ['Del', 'Remove line'],
  ['Ctrl+N', 'New sale'],
];

/** New sale. Full screen, inside the POS app: switching back to the dashboard keeps the open bill. */
export default function SaleScreen({ session, active, onExit }: { session: PosSession; active: boolean; onExit: () => void }) {
  const [mode, setMode] = useState<Mode>(() => startingMode(session));
  const sale = useSale(session.outlet.id, mode === 'touch' ? 'dine_in' : 'takeaway');
  const [dialog, setDialog] = useState<DialogState>(null);
  const [notice, setNotice] = useState<{ text: string; tone: 'info' | 'bad' } | null>(null);
  const [lastBill, setLastBill] = useState<Receipt | null>(null);
  const [payError, setPayError] = useState('');
  const paper = session.counter?.printer_paper ?? '80mm';
  const { catalog, cart, totals } = sale;

  const say = useCallback((text: string, tone: 'info' | 'bad' = 'info') => setNotice({ text, tone }), []);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), notice.tone === 'bad' ? 7000 : 3500);
    return () => window.clearTimeout(t);
  }, [notice]);

  const switchMode = () => {
    const next: Mode = mode === 'touch' ? 'keyboard' : 'touch';
    setMode(next);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      /* ignore */
    }
  };

  const pay = useCallback(
    async (cash: number, card: number) => {
      setPayError('');
      const { receipt, error } = await sale.pay(cash, card);
      if (error || !receipt) {
        setPayError(error ?? '');
        say(error ?? "The bill wasn't saved.", 'bad');
        return false;
      }
      setDialog(null);
      setLastBill(receipt);
      printReceipt(receipt, paper);
      const saved = receipt.table ? `Table ${receipt.table} paid.` : 'Bill saved.';
      say(receipt.change > 0 ? `${saved} Give Rs ${money(receipt.change)} change.` : saved);
      return true;
    },
    [sale, paper, say],
  );

  /** Sends the new items to the table as a round, and prints the kitchen ticket for that round. */
  const sendRound = useCallback(async () => {
    const table = cart.tab?.table ?? '';
    const { round, lines, error } = await sale.sendToTable();
    if (error || !lines) {
      say(error ?? "The items weren't sent.", 'bad');
      return false;
    }
    printKitchenTicket({ outletName: session.outlet.name, counter: session.counter?.counter_name ?? null, orderType: 'dine_in', table, lines, label: cart.customer?.name ?? 'Walk-in', round }, paper);
    say(`Round ${round} sent to Table ${table}.${paper === 'none' ? ' (No printer set, so no kitchen ticket.)' : ''}`);
    return true;
  }, [cart.tab, cart.customer, sale, session, paper, say]);

  const printCheck = useCallback(() => {
    if (!sale.activeTab || !catalog) return;
    if (paper === 'none') {
      say('This counter has no printer set.', 'bad');
      return;
    }
    printGuestCheck({ outlet: catalog.outlet, tab: sale.activeTab, billDiscount: totals.billDiscount, total: totals.total }, paper);
    say(totals.unsent ? 'Bill printed. The new items are on it too, but not sent to the kitchen yet.' : 'Bill printed for the table.');
  }, [sale.activeTab, catalog, paper, totals, say]);

  const leaveTable = useCallback(() => {
    const err = sale.leaveTable();
    if (err) say(err, 'bad');
  }, [sale, say]);

  const table: TableControls = {
    tab: sale.activeTab,
    label: cart.tab?.table ?? null,
    sending: sale.sending,
    onSend: sendRound,
    onPrintCheck: printCheck,
    onEdit: () => sale.activeTab && setDialog({ kind: 'table-edit' }),
    onLeave: leaveTable,
    onVoid: (line) => setDialog({ kind: 'void', line }),
    onTables: () => setDialog({ kind: 'tables' }),
  };

  // F10 opens the tables in either layout.
  useEffect(() => {
    if (!active || dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F10') {
        e.preventDefault();
        setDialog({ kind: 'tables' });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, dialog]);

  const kot = () => {
    if (cart.tab) {
      sendRound();
      return;
    }
    printKitchenTicket(
      { outletName: session.outlet.name, counter: session.counter?.counter_name ?? null, orderType: cart.orderType, table: cart.table, lines: cart.lines, label: cart.customer?.name ?? 'Walk-in' },
      paper,
    );
    say(paper === 'none' ? 'This counter has no printer set, so no kitchen ticket was printed.' : 'Kitchen ticket sent to the printer.');
  };

  const newSale = () => (cart.lines.length ? setDialog({ kind: 'new-sale' }) : cart.tab ? leaveTable() : sale.clear());
  const close = useCallback(() => setDialog(null), []);
  const lineForDiscount = dialog?.kind === 'line-discount' ? cart.lines.find((l) => l.key === dialog.key) : undefined;

  const who = [session.outlet.name, session.counter?.counter_name, `Cashier: ${session.user.name}`].filter(Boolean).join(' · ');

  return (
    <div className={`ps-screen is-${mode}`} hidden={!active}>
      <header className="ps-head">
        <div className="ps-head-left">
          <button type="button" className="ps-back" onClick={onExit} title="Back to the dashboard">
            ←
          </button>
          <strong className="ps-brand">POS</strong>
          <button type="button" className={`ps-badge is-${mode}`} onClick={switchMode} title="Switch between touch and keyboard layouts on this machine">
            {mode === 'touch' ? 'Touch mode' : 'Keyboard mode'}
          </button>
          <span className="ps-who">{who}</span>
        </div>
        <div className="ps-head-right">
          {lastBill && (
            <button type="button" className="ps-lastbill" onClick={() => printReceipt(lastBill, paper)} title="Print the last bill again">
              Last bill <strong>{lastBill.number}</strong> · Reprint
            </button>
          )}
          <button type="button" className={`ps-btn is-table${cart.tab ? ' is-on' : ''}`} onClick={() => setDialog({ kind: 'tables' })} title="Open tables (F10)">
            {cart.tab ? `Table ${cart.tab.table}` : 'Tables'} ({sale.tables?.length ?? 0})
          </button>
          {mode === 'touch' ? (
            <>
              <button type="button" className="ps-btn" onClick={() => setDialog({ kind: 'recall' })}>
                Held orders ({sale.held.length})
              </button>
              <button type="button" className="ps-btn is-accent" onClick={newSale}>
                + New order
              </button>
            </>
          ) : (
            <span className="ps-muted">
              Held <strong>{sale.held.length}</strong> (F8)
            </span>
          )}
        </div>
      </header>

      {notice && (
        <div className={`ps-notice is-${notice.tone}`} role={notice.tone === 'bad' ? 'alert' : 'status'}>
          {notice.text}
        </div>
      )}

      {sale.catalogError && !catalog ? (
        <div className="ps-pad">
          <p className="ps-error">{sale.catalogError}</p>
          <button type="button" className="ps-btn" onClick={sale.loadCatalog}>
            Try again
          </button>
        </div>
      ) : mode === 'touch' ? (
        <TouchSale
          sale={sale}
          onPay={() => {
            setPayError('');
            setDialog({ kind: 'pay' });
          }}
          onKot={kot}
          table={table}
          onCustomer={() => setDialog({ kind: 'customer' })}
          onBillDiscount={() => setDialog({ kind: 'bill-discount' })}
          onNotice={(t) => say(t)}
        />
      ) : (
        <KeyboardSale
          sale={sale}
          active={active && !dialog && !!catalog?.drawer.open}
          onPay={pay}
          table={table}
          onCustomer={() => setDialog({ kind: 'customer' })}
          onBillDiscount={() => setDialog({ kind: 'bill-discount' })}
          onLineDiscount={(key) => setDialog({ kind: 'line-discount', key })}
          onRecall={() => setDialog({ kind: 'recall' })}
          onNewSale={newSale}
          onNotice={(t) => say(t)}
        />
      )}

      {mode === 'keyboard' && (
        <footer className="ps-keys" aria-label="Keyboard shortcuts">
          {SHORTCUTS.map(([k, label]) => (
            <span key={k}>
              <kbd>{k}</kbd> {label}
            </span>
          ))}
        </footer>
      )}

      {catalog && !catalog.drawer.open && active && <DrawerGate status={catalog.drawer.status} onOpened={sale.loadCatalog} />}

      {dialog?.kind === 'customer' && (
        <CustomerDialog
          current={cart.customer}
          onPick={(c) => {
            sale.setCustomer(c);
            close();
          }}
          onClose={close}
        />
      )}
      {dialog?.kind === 'recall' && (
        <RecallDialog
          held={sale.held}
          onRecall={(id) => {
            const err = sale.recall(id);
            if (err) say(err, 'bad');
            close();
          }}
          onDiscard={sale.discardHeld}
          onClose={close}
        />
      )}
      {dialog?.kind === 'bill-discount' && (
        <DiscountDialog
          title="Bill discount"
          base={totals.net}
          current={totals.billDiscount}
          maxPercent={sale.maxDiscount}
          allowAmount
          onApply={(v, unit) => sale.setBillDiscount(unit === 'percent' ? Math.round(totals.net * v) / 100 : v)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'line-discount' && lineForDiscount && (
        <DiscountDialog
          title={`Discount on ${lineForDiscount.item.name}`}
          base={lineForDiscount.item.price * lineForDiscount.qty}
          current={lineForDiscount.discount}
          maxPercent={sale.maxDiscount}
          allowAmount={false}
          onApply={(v) => sale.setLineDiscount(lineForDiscount.key, v)}
          onClose={close}
        />
      )}
      {dialog?.kind === 'tables' && (
        <TablesDialog
          tables={sale.tables}
          error={sale.tablesError}
          currentId={cart.tab?.id ?? null}
          onRefresh={sale.loadTables}
          onPick={(t) => {
            const err = sale.pickTable(t);
            if (err) say(err, 'bad');
            else {
              say(cart.lines.length && !cart.tab ? `Table ${t.table}: the items on screen are new for this table. Send them to the kitchen.` : `Table ${t.table} on screen.`);
              close();
            }
          }}
          onOpen={sale.openTable}
          onCloseTable={sale.closeTable}
          onClose={close}
        />
      )}
      {dialog?.kind === 'table-edit' && sale.activeTab && <TableEditDialog tab={sale.activeTab} onSave={sale.updateTable} onClose={close} />}
      {dialog?.kind === 'void' && <VoidDialog line={dialog.line} onVoid={(reason) => sale.voidTableLine(dialog.line.id, reason)} onClose={close} />}
      {dialog?.kind === 'pay' && <PayDialog total={totals.total} customer={cart.customer} paying={sale.paying} error={payError} onPay={pay} onClose={close} />}
      {dialog?.kind === 'new-sale' && (
        <div className="ps-scrim" onMouseDown={(e) => e.target === e.currentTarget && close()}>
          <div className="ps-dialog" role="alertdialog" aria-modal="true" aria-label="Start a new sale">
            <div className="ps-dialog-head">
              <h2>Start a new sale?</h2>
            </div>
            <p className="ps-muted">
              {cart.tab
                ? `${cart.lines.length} new ${cart.lines.length === 1 ? 'item is' : 'items are'} not sent to Table ${cart.tab.table} yet. Send them to the kitchen, or clear them. The table stays open either way.`
                : `The open bill has ${cart.lines.length} ${cart.lines.length === 1 ? 'item' : 'items'} (Rs ${money(cart.lines.reduce((s, l) => s + lineAmount(l), 0))}). Hold it to come back to it, or clear it.`}
            </p>
            <div className="ps-dialog-foot">
              <button type="button" className="ps-btn" onClick={close} autoFocus>
                Cancel
              </button>
              <button
                type="button"
                className="ps-btn"
                onClick={() => {
                  sale.clear();
                  close();
                }}
              >
                {cart.tab ? 'Clear new items' : 'Clear bill'}
              </button>
              <button
                type="button"
                className="ps-btn is-accent"
                onClick={async () => {
                  close();
                  if (!cart.tab) sale.hold();
                  else {
                    // The table stays open; the screen goes back to a fresh bill once the items are sent.
                    if (await sendRound()) sale.clear();
                  }
                }}
              >
                {cart.tab ? 'Send to kitchen' : 'Hold it'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
