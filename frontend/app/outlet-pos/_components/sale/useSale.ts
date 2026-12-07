'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { posApi, posErrorMessage } from '@/lib/posApi';

export type CatalogItem = { id: number; code: string; name: string; unit: string | null; category: string; price: number; available: number };
export type Catalog = {
  items: CatalogItem[];
  categories: string[];
  drawer: { open: boolean; status: string; opening_balance: number };
  rules: { max_discount_percent: number; can_approve_discounts: boolean };
  outlet: { id: number; name: string; code: string | null; address: string | null; phone: string | null };
};
export type OrderType = 'dine_in' | 'takeaway' | 'delivery';
export type Customer = { id: number; name: string; phone?: string | null; points?: number };
export type Line = { key: string; item: CatalogItem; qty: number; discount: number };
export type Held = { id: string; savedAt: string; lines: Line[]; orderType: OrderType; customer: Customer | null; billDiscount: number; table: string };
export type Receipt = {
  id: number;
  number: string;
  sold_at: string;
  order_type: OrderType | null;
  customer: string;
  cashier: string | null;
  counter: string | null;
  outlet: { name: string; code: string | null; address: string | null; phone: string | null };
  items: { code: string; name: string; quantity: number; price: number; discount: number; amount: number }[];
  subtotal: number;
  bill_discount: number;
  total: number;
  cash: number;
  card: number;
  tendered: number;
  change: number;
  credit: number;
  points: number;
  table?: string; // set when a table bill was paid
};

/** An item already served to a table (kept on the server), and the table's open bill. */
export type TabLine = {
  id: number;
  item_id: number;
  name: string;
  code: string | null;
  unit: string | null;
  quantity: number;
  price: number;
  round: number;
  added_at: string | null;
  added_by: string | null;
  voided: boolean;
  voided_by: string | null;
  void_reason: string | null;
};
export type TableTab = {
  id: number;
  table: string;
  guests: number | null;
  customer_name: string | null;
  customer: Customer | null;
  opened_at: string | null;
  opened_by: string | null;
  rounds: number;
  items: number;
  total: number;
  lines: TabLine[];
};
export type TableDetails = { table: string; guests?: number | null; customer_name?: string | null };

export const ORDER_TYPES: { key: OrderType; label: string }[] = [
  { key: 'dine_in', label: 'Dine-in' },
  { key: 'takeaway', label: 'Takeaway' },
  { key: 'delivery', label: 'Delivery' },
];

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const newRef = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Same sums as the server: discount per unit rounded, then times quantity. */
export function lineAmount(line: Pick<Line, 'qty' | 'discount'> & { item: Pick<CatalogItem, 'price'> }): number {
  const off = r2((line.item.price * line.discount) / 100);
  return r2((line.item.price - off) * line.qty);
}

/**
 * The bill on screen. With `tab` set it belongs to a table: `lines` are the new items not yet sent to the
 * kitchen, and what the table has already had lives on the server.
 */
type Cart = { lines: Line[]; orderType: OrderType; customer: Customer | null; billDiscount: number; table: string; ref: string; tab?: { id: number; table: string } | null };
const emptyCart = (orderType: OrderType): Cart => ({ lines: [], orderType, customer: null, billDiscount: 0, table: '', ref: newRef(), tab: null });

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function writeJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked */
  }
}

/**
 * The bill being rung up, shared by the touch and keyboard screens. The open bill and held bills are kept on
 * this machine, so a refresh or a dropped connection loses nothing. Each bill carries a reference that the
 * server uses to save it only once, however many times Pay is pressed.
 */
export function useSale(outletId: number, defaultOrderType: OrderType) {
  const cartKey = `pos_cart_${outletId}`;
  const heldKey = `pos_held_${outletId}`;

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState('');
  const [cart, setCart] = useState<Cart>(() => readJson<Cart>(cartKey, emptyCart(defaultOrderType)));
  const [held, setHeld] = useState<Held[]>(() => readJson<Held[]>(heldKey, []));
  const [paying, setPaying] = useState(false);
  const [tables, setTables] = useState<TableTab[] | null>(null);
  const [tablesError, setTablesError] = useState('');
  const [sending, setSending] = useState(false);
  const cartRef = useRef(cart);
  useLayoutEffect(() => {
    cartRef.current = cart;
  }, [cart]);

  useEffect(() => writeJson(cartKey, cart), [cart, cartKey]);
  useEffect(() => writeJson(heldKey, held), [held, heldKey]);

  const loadCatalog = useCallback(async () => {
    try {
      const res = await posApi().get('/outlet-pos/catalog');
      const data: Catalog = res.data.data;
      setCatalog(data);
      setCatalogError('');
      // Keep prices and stock on the open bill up to date.
      const byId = new Map(data.items.map((i) => [i.id, i]));
      setCart((c) => ({ ...c, lines: c.lines.filter((l) => byId.has(l.item.id)).map((l) => ({ ...l, item: byId.get(l.item.id) as CatalogItem })) }));
    } catch (err) {
      setCatalogError(posErrorMessage(err, "Couldn't load the items."));
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  /** Open tables. A table paid or closed at another counter drops off this screen too. */
  const loadTables = useCallback(async () => {
    try {
      const res = await posApi().get('/outlet-pos/tables');
      const list: TableTab[] = res.data?.data ?? [];
      setTables(list);
      setTablesError('');
      setCart((c) => (c.tab && !list.some((t) => t.id === c.tab?.id) ? { ...c, tab: null, table: '' } : c));
    } catch (err) {
      setTablesError(posErrorMessage(err, "Couldn't load the tables."));
    }
  }, []);

  useEffect(() => {
    loadTables();
    const timer = window.setInterval(() => !document.hidden && loadTables(), 30_000);
    return () => window.clearInterval(timer);
  }, [loadTables]);

  const putTable = useCallback((tab: TableTab) => setTables((list) => [...(list ?? []).filter((t) => t.id !== tab.id), tab].sort((a, b) => String(a.opened_at).localeCompare(String(b.opened_at)))), []);
  const tabId = cart.tab?.id ?? null;
  const activeTab = useMemo(() => (tabId ? tables?.find((t) => t.id === tabId) ?? null : null), [tables, tabId]);

  const maxDiscount = catalog?.rules.can_approve_discounts ? 100 : catalog?.rules.max_discount_percent ?? 0;

  /** How many of an item are on the bill already (all lines). */
  const onBill = useCallback((itemId: number, except?: string) => cartRef.current.lines.filter((l) => l.item.id === itemId && l.key !== except).reduce((s, l) => s + l.qty, 0), []);

  /** Adds an item; returns a message if there isn't enough stock. */
  const add = useCallback(
    (item: CatalogItem, qty = 1): string | null => {
      const left = item.available - onBill(item.id);
      if (left <= 0) return `No ${item.name} left at this outlet.`;
      const take = Math.min(qty, left);
      setCart((c) => {
        const same = c.lines.find((l) => l.item.id === item.id && l.discount === 0);
        const lines = same
          ? c.lines.map((l) => (l === same ? { ...l, qty: r2(l.qty + take) } : l))
          : [...c.lines, { key: newRef(), item, qty: take, discount: 0 }];
        return { ...c, lines };
      });
      return take < qty ? `Only ${left} ${item.name} left; added ${take}.` : null;
    },
    [onBill],
  );

  const setQty = useCallback(
    (key: string, qty: number): string | null => {
      const line = cartRef.current.lines.find((l) => l.key === key);
      if (!line) return null;
      if (!(qty > 0)) {
        setCart((c) => ({ ...c, lines: c.lines.filter((l) => l.key !== key) }));
        return null;
      }
      const left = line.item.available - onBill(line.item.id, key);
      const q = Math.min(r2(qty), left);
      setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, qty: q } : l)) }));
      return q < qty ? `Only ${left} ${line.item.name} left.` : null;
    },
    [onBill],
  );

  const remove = useCallback((key: string) => setCart((c) => ({ ...c, lines: c.lines.filter((l) => l.key !== key) })), []);

  const setLineDiscount = useCallback(
    (key: string, percent: number): string | null => {
      const p = Math.max(0, Math.min(100, r2(percent || 0)));
      if (p > maxDiscount) return `Discounts above ${maxDiscount}% need a manager.`;
      setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, discount: p } : l)) }));
      return null;
    },
    [maxDiscount],
  );

  // A table's bill is what it has had already plus the new items.
  const served = useMemo(() => (activeTab ? activeTab.lines.filter((l) => !l.voided) : []), [activeTab]);
  const servedTotal = useMemo(() => r2(served.reduce((s, l) => s + r2(l.price * l.quantity), 0)), [served]);

  const totals = useMemo(() => {
    const newGross = r2(cart.lines.reduce((s, l) => s + l.item.price * l.qty, 0));
    const newNet = r2(cart.lines.reduce((s, l) => s + lineAmount(l), 0));
    const gross = r2(newGross + servedTotal);
    const net = r2(newNet + servedTotal);
    const billDiscount = Math.min(cart.billDiscount, net);
    return {
      count: cart.lines.length + served.length,
      unsent: cart.lines.length,
      qty: r2(cart.lines.reduce((s, l) => s + l.qty, 0) + served.reduce((s, l) => s + l.quantity, 0)),
      gross,
      lineDiscounts: r2(newGross - newNet),
      net,
      billDiscount,
      total: r2(net - billDiscount),
    };
  }, [cart, served, servedTotal]);

  const setBillDiscount = useCallback(
    (amount: number): string | null => {
      const a = Math.max(0, r2(amount || 0));
      const net = r2(cartRef.current.lines.reduce((s, l) => s + lineAmount(l), 0) + servedTotal);
      if (a > r2((net * maxDiscount) / 100) + 0.004) return `A bill discount above ${maxDiscount}% needs a manager.`;
      setCart((c) => ({ ...c, billDiscount: a }));
      return null;
    },
    [maxDiscount, servedTotal],
  );

  const setOrderType = useCallback((orderType: OrderType) => setCart((c) => ({ ...c, orderType })), []);
  const setCustomer = useCallback((customer: Customer | null) => setCart((c) => ({ ...c, customer })), []);
  const setTable = useCallback((table: string) => setCart((c) => ({ ...c, table: table.slice(0, 20) })), []);
  const clear = useCallback(() => setCart(emptyCart(defaultOrderType)), [defaultOrderType]);

  /** Puts the open bill aside and starts a new one. (A table's bill is kept on its table instead.) */
  const hold = useCallback(() => {
    const c = cartRef.current;
    if (!c.lines.length || c.tab) return false;
    setHeld((h) => [{ id: c.ref, savedAt: new Date().toISOString(), lines: c.lines, orderType: c.orderType, customer: c.customer, billDiscount: c.billDiscount, table: c.table }, ...h].slice(0, 30));
    setCart(emptyCart(defaultOrderType));
    return true;
  }, [defaultOrderType]);

  /** Brings back a held bill; the open one (if any) is held in its place. */
  const recall = useCallback(
    (id: string): string | null => {
      const target = held.find((h) => h.id === id);
      if (!target) return null;
      const c = cartRef.current;
      if (c.tab && c.lines.length) return `Send the new items to Table ${c.tab.table} first, or clear them.`;
      setHeld((h) => {
        const rest = h.filter((x) => x.id !== id);
        return c.lines.length
          ? [{ id: c.ref, savedAt: new Date().toISOString(), lines: c.lines, orderType: c.orderType, customer: c.customer, billDiscount: c.billDiscount, table: c.table }, ...rest]
          : rest;
      });
      setCart({ lines: target.lines, orderType: target.orderType, customer: target.customer, billDiscount: target.billDiscount, table: target.table, ref: target.id, tab: null });
      return null;
    },
    [held],
  );

  const discardHeld = useCallback((id: string) => setHeld((h) => h.filter((x) => x.id !== id)), []);

  // ---- Tables -----------------------------------------------------------------------------------

  /** Opens a bill for a table and switches the screen to it. Items already rung up go to that table. */
  const openTable = useCallback(async (details: TableDetails): Promise<string | null> => {
    const c = cartRef.current;
    if (c.tab && c.lines.length) return `Send the new items to Table ${c.tab.table} first, or clear them.`;
    try {
      const res = await posApi().post('/outlet-pos/tables', { ...details, loyalty_customer_id: c.customer?.id });
      const tab: TableTab = res.data.data;
      putTable(tab);
      setCart((x) => ({ ...x, tab: { id: tab.id, table: tab.table }, table: tab.table, orderType: 'dine_in', customer: tab.customer ?? x.customer }));
      return null;
    } catch (err) {
      return posErrorMessage(err, "The table wasn't opened. Try again.");
    }
  }, [putTable]);

  /** Switches the screen to a table's bill, to add to it or take the payment. */
  const pickTable = useCallback((tab: TableTab): string | null => {
    const c = cartRef.current;
    if (c.tab?.id === tab.id) return null;
    if (c.tab && c.lines.length) return `Send the new items to Table ${c.tab.table} first, or clear them.`;
    // Items rung up without a table are added to the chosen table.
    setCart((x) => ({ ...x, tab: { id: tab.id, table: tab.table }, table: tab.table, orderType: 'dine_in', customer: tab.customer, billDiscount: 0 }));
    return null;
  }, []);

  /** Leaves the table (it stays open) and starts a fresh bill. */
  const leaveTable = useCallback((): string | null => {
    const c = cartRef.current;
    if (c.tab && c.lines.length) return `Send the new items to Table ${c.tab.table} first, or clear them.`;
    setCart(emptyCart(defaultOrderType));
    return null;
  }, [defaultOrderType]);

  /**
   * Sends the new items to the table as one round (for the kitchen ticket). The round carries the bill's
   * reference, so pressing it twice, or retrying after a dropped connection, adds it only once.
   */
  const sendToTable = useCallback(async (): Promise<{ round?: number; lines?: Line[]; error?: string }> => {
    const c = cartRef.current;
    if (!c.tab) return { error: 'Choose a table first.' };
    if (!c.lines.length) return { error: 'Add the items the table ordered.' };
    setSending(true);
    try {
      const res = await posApi().post(`/outlet-pos/tables/${c.tab.id}/items`, {
        round_ref: c.ref,
        items: c.lines.map((l) => ({ inventory_item_id: l.item.id, quantity: l.qty })),
      });
      putTable(res.data.data);
      setCart((x) => (x.ref === c.ref ? { ...x, lines: [], ref: newRef() } : x));
      loadCatalog();
      return { round: res.data.round, lines: c.lines };
    } catch (err) {
      return { error: posErrorMessage(err, "The items weren't sent to the table. Try again.") };
    } finally {
      setSending(false);
    }
  }, [putTable, loadCatalog]);

  /** Takes a served item off the table, with the reason (kept on record). */
  const voidTableLine = useCallback(async (lineId: number, reason: string): Promise<string | null> => {
    const c = cartRef.current;
    if (!c.tab) return null;
    try {
      const res = await posApi().post(`/outlet-pos/tables/${c.tab.id}/lines/${lineId}/void`, { reason });
      putTable(res.data.data);
      loadCatalog();
      return null;
    } catch (err) {
      return posErrorMessage(err, "The item wasn't removed. Try again.");
    }
  }, [putTable, loadCatalog]);

  /** Closes a table with nothing on it. */
  const closeTable = useCallback(async (tab: TableTab): Promise<string | null> => {
    try {
      await posApi().post(`/outlet-pos/tables/${tab.id}/cancel`);
      setTables((list) => (list ?? []).filter((t) => t.id !== tab.id));
      setCart((c) => (c.tab?.id === tab.id ? emptyCart(defaultOrderType) : c));
      return null;
    } catch (err) {
      return posErrorMessage(err, "The table wasn't closed. Try again.");
    }
  }, [defaultOrderType]);

  /** Moves the open table's bill to another table, or changes the guests. */
  const updateTable = useCallback(async (details: Partial<TableDetails>): Promise<string | null> => {
    const c = cartRef.current;
    if (!c.tab) return null;
    try {
      const res = await posApi().patch(`/outlet-pos/tables/${c.tab.id}`, details);
      const tab: TableTab = res.data.data;
      putTable(tab);
      setCart((x) => (x.tab?.id === tab.id ? { ...x, tab: { id: tab.id, table: tab.table }, table: tab.table } : x));
      return null;
    } catch (err) {
      return posErrorMessage(err, "The table wasn't changed. Try again.");
    }
  }, [putTable]);

  /** End of the meal: sends anything new, then takes the payment for the whole table. */
  const payTable = useCallback(async (cash: number, card: number): Promise<{ receipt?: Receipt; error?: string }> => {
    const c = cartRef.current;
    if (!c.tab) return { error: 'Choose a table first.' };
    setPaying(true);
    try {
      if (c.lines.length) {
        const sent = await sendToTable();
        if (sent.error) return { error: sent.error };
      }
      const res = await posApi().post(`/outlet-pos/tables/${c.tab.id}/settle`, {
        client_ref: `table-${c.tab.id}`,
        bill_discount: c.billDiscount || undefined,
        cash: r2(cash) || undefined,
        card: r2(card) || undefined,
        loyalty_customer_id: c.customer?.id ?? null,
      });
      const receipt: Receipt = res.data.data;
      const paidId = c.tab.id;
      setTables((list) => (list ?? []).filter((t) => t.id !== paidId));
      setCart(emptyCart(defaultOrderType));
      loadCatalog();
      return { receipt };
    } catch (err) {
      return { error: posErrorMessage(err, "The payment wasn't saved. Try again.") };
    } finally {
      setPaying(false);
    }
  }, [sendToTable, defaultOrderType, loadCatalog]);

  /** Saves the bill. On failure the bill stays as it is, so trying again can't save it twice. */
  const pay = useCallback(async (cash: number, card: number): Promise<{ receipt?: Receipt; error?: string }> => {
    const c = cartRef.current;
    if (c.tab) return payTable(cash, card);
    if (!c.lines.length) return { error: 'Add at least one item to the bill.' };
    setPaying(true);
    try {
      const res = await posApi().post('/outlet-pos/sell', {
        client_ref: c.ref,
        items: c.lines.map((l) => ({ inventory_item_id: l.item.id, quantity: l.qty, discount_percent: l.discount || undefined })),
        bill_discount: c.billDiscount || undefined,
        cash: r2(cash) || undefined,
        card: r2(card) || undefined,
        order_type: c.orderType,
        loyalty_customer_id: c.customer?.id,
        note: c.orderType === 'dine_in' && c.table.trim() ? `Table ${c.table.trim()}` : undefined,
      });
      const receipt: Receipt = res.data.data;
      setCart(emptyCart(defaultOrderType));
      loadCatalog();
      return { receipt };
    } catch (err) {
      return { error: posErrorMessage(err, "The bill wasn't saved. Try again.") };
    } finally {
      setPaying(false);
    }
  }, [defaultOrderType, loadCatalog, payTable]);

  return {
    tables,
    tablesError,
    loadTables,
    activeTab,
    sending,
    openTable,
    pickTable,
    leaveTable,
    sendToTable,
    voidTableLine,
    closeTable,
    updateTable,
    catalog,
    catalogError,
    loadCatalog,
    cart,
    totals,
    held,
    paying,
    maxDiscount,
    add,
    setQty,
    remove,
    setLineDiscount,
    setBillDiscount,
    setOrderType,
    setCustomer,
    setTable,
    clear,
    hold,
    recall,
    discardHeld,
    pay,
  };
}

export type Sale = ReturnType<typeof useSale>;
