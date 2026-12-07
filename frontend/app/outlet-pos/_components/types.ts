export type PosSession = {
  user: { id: number; name: string; email: string };
  outlet: { id: number; name: string; code: string | null; business_model?: string | null; franchise_discount?: number | null };
  is_outlet_login: boolean;
  counter: {
    counter_name: string;
    pos_device: string | null;
    pos_screen_size: string | null;
    printer_paper: string | null;
    printer_connection: string | null;
    has_barcode_scanner: boolean;
    has_cash_drawer: boolean;
    has_weighing_scale: boolean;
  } | null;
};

export type Period = 'today' | 'yesterday' | 'week' | 'month';

export type Kpi = { value: number; previous: number };

export type Bill = {
  id: number;
  number: string;
  sold_at: string;
  counter: string;
  customer: string;
  payment_type: string;
  amount: number;
  balance: number;
};

export type Dashboard = {
  outlet: { id: number; name: string; code: string | null };
  period: { key: Period; from: string; to: string; compare_label: string };
  kpis: { sales: Kpi; bills: Kpi; average_bill: Kpi; items: Kpi };
  buckets: { label: string; title: string; value: number }[];
  payments: { type: string; amount: number }[];
  cashiers: { name: string; counter_name: string | null; status: string; sales: number; bills: number }[];
  counters: { counter_name: string; cashier: string; pos_device: string | null; state: 'selling' | 'online' | 'offline' | 'off'; last_sale_at: string | null }[];
  incoming_transfers?: number;
  low_stock: { count: number; items: { name: string; unit: string | null; available: number; minimum: number }[] };
  bills: Bill[];
  generated_at: string;
};

export type ViewKey = 'dashboard' | 'sale' | 'receive' | 'returns' | 'expenses' | 'bills' | 'stock' | 'customers' | 'drawer' | 'counters' | 'reports';

export type TransferLine = { id: number; item: string; code: string | null; unit: string | null; quantity: number; received_quantity: number | null; sell_price: number; unit_price: number };
export type Transfer = {
  reference: string;
  status: 'pending' | 'accepted' | 'returned';
  /** Franchise outlets are invoiced the selling price less their discount; company-owned outlets get no invoice. */
  business_model: 'franchise' | 'company_owned';
  discount_percent: number;
  value_at_sell_price: number;
  discount_amount: number;
  invoice_total: number | null;
  invoice_for_received: number | null;
  payment_terms: 'on_delivery' | 'credit' | null;
  credit_days: number | null;
  due_date: string | null;
  sent_at: string | null;
  sent_by: string | null;
  notes: string | null;
  received_at: string | null;
  received_by: string | null;
  receive_note: string | null;
  total_quantity: number;
  total_received: number;
  value: number;
  lines: TransferLine[];
};

export type StockItem = {
  id: number;
  code: string;
  name: string;
  unit: string | null;
  category: string;
  price: number;
  available: number;
  received: number;
  sold: number;
  on_tables: number;
  incoming: number;
  minimum: number;
  value: number;
  state: 'ok' | 'low' | 'out';
};
export type StockList = {
  items: StockItem[];
  categories: string[];
  summary: { items: number; in_stock: number; low: number; out: number; value: number; incoming: number };
  generated_at: string;
};

export type DrawerMovement = {
  at: string;
  type: 'opening' | 'sale' | 'expense' | 'count' | 'handover';
  label: string;
  reference: string | null;
  note: string | null;
  by: string | null;
  in: number;
  out: number;
  balance: number | null;
  status?: string;
};
export type DrawerDay = {
  date: string;
  is_today: boolean;
  status: 'open' | 'closed' | 'not_opened';
  opened_at: string | null;
  opened_by: string | null;
  closed_at: string | null;
  closed_by: string | null;
  opening: number;
  cash_sales: number;
  cash_expenses?: number;
  cash_bills: number;
  card_sales: number;
  credit_sales: number;
  bills: number;
  expected: number;
  counted: number | null;
  difference: number | null;
  handed_over: number;
};
export type DrawerReport = {
  drawer: { balance: number; updated_at: string | null; today: { open: boolean; status: string; opening_balance: number } };
  day: DrawerDay;
  movements: DrawerMovement[];
  days: { date: string; status: string; opening: number; cash_sales: number; expected: number; counted: number | null; difference: number | null }[];
};

/** Returning stock to the factory (leftovers at closing, expired or damaged goods). */
export type ReturnReason = 'leftover' | 'expired' | 'damaged' | 'other';

export type ReturnableItem = {
  id: number;
  code: string;
  name: string;
  unit: string | null;
  category: string;
  price: number;
  your_price: number;
  available: number;
};

export type StockReturnLine = {
  id: number;
  inventory_item_id: number;
  name: string;
  unit: string | null;
  quantity: number;
  received_quantity: number | null;
  restocked_quantity: number | null;
  wasted_quantity?: number | null;
  waste_reason?: string | null;
  sell_price: number;
  unit_price: number;
};

export type StockReturn = {
  id: number;
  reference: string;
  outlet: { id: number; name: string; code: string | null } | null;
  reason: ReturnReason;
  note: string | null;
  status: 'pending' | 'received' | 'cancelled';
  business_model: string | null;
  discount_percent: number;
  sent_by: string | null;
  sent_at: string | null;
  received_by: string | null;
  received_at: string | null;
  receive_note: string | null;
  cancelled_by: string | null;
  cancelled_at: string | null;
  item_count: number;
  total_quantity: number;
  received_total: number | null;
  restocked_total: number | null;
  wasted_total?: number | null;
  value_at_sell_price: number;
  credit_value: number;
  lines: StockReturnLine[];
};
