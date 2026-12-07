<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletSale;
use App\Models\User;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

/**
 * Bills (/outlet-pos, Bills): every bill at this outlet, filtered by day, payment, order type, cashier,
 * amount or a search, with totals for what's shown, and one bill in full for reprinting.
 *
 * How a bill was paid: on credit if anything is left unpaid; split if part cash and part card; otherwise
 * cash or card. Older bills only kept a payment type, which is used when the parts are missing.
 */
class OutletPosBillsController extends OutletPosSaleController
{
    private const PER_PAGE = 25;

    public function index(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }

        $validator = Validator::make($request->all(), [
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:from'],
            'q' => ['nullable', 'string', 'max:80'],
            'payment' => ['nullable', Rule::in(['cash', 'card', 'split', 'credit'])],
            'order_type' => ['nullable', Rule::in(['dine_in', 'takeaway', 'delivery'])],
            'cashier' => ['nullable', 'integer'],
            'min' => ['nullable', 'numeric', 'min:0'],
            'max' => ['nullable', 'numeric', 'min:0'],
            'sort' => ['nullable', Rule::in(['newest', 'oldest', 'highest', 'lowest'])],
            'page' => ['nullable', 'integer', 'min:1'],
        ], ['to.after_or_equal' => 'The end day is before the start day.']);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $f = $validator->validated();
        $from = $f['from'] ?? now()->toDateString();
        $to = $f['to'] ?? $from;

        $parts = Schema::hasColumn('outlet_sales', 'cash_amount') && Schema::hasColumn('outlet_sales', 'card_amount');
        $query = $this->filtered($outlet, $f, $from, $to, $parts);

        // Totals for everything that matches, not just this page.
        $cashSql = $parts ? "COALESCE(cash_amount, CASE WHEN payment_type = 'card' THEN 0 ELSE paid_amount END)" : "CASE WHEN payment_type = 'card' THEN 0 ELSE paid_amount END";
        $cardSql = $parts ? "COALESCE(card_amount, CASE WHEN payment_type = 'card' THEN paid_amount ELSE 0 END)" : "CASE WHEN payment_type = 'card' THEN paid_amount ELSE 0 END";
        $sum = (clone $query)->selectRaw("COUNT(*) as bills, COALESCE(SUM(total_amount),0) as total, COALESCE(SUM(discount_amount),0) as discount,
            COALESCE(SUM({$cashSql}),0) as cash, COALESCE(SUM({$cardSql}),0) as card,
            COALESCE(SUM(CASE WHEN balance_amount > 0 THEN balance_amount ELSE 0 END),0) as credit")->first();

        $sort = $f['sort'] ?? 'newest';
        $page = (int) ($f['page'] ?? 1);
        $rows = (clone $query)
            ->when($sort === 'newest', fn ($q) => $q->orderByDesc('sale_date')->orderByDesc('id'))
            ->when($sort === 'oldest', fn ($q) => $q->orderBy('sale_date')->orderBy('id'))
            ->when($sort === 'highest', fn ($q) => $q->orderByDesc('total_amount')->orderByDesc('id'))
            ->when($sort === 'lowest', fn ($q) => $q->orderBy('total_amount')->orderBy('id'))
            ->offset(($page - 1) * self::PER_PAGE)
            ->limit(self::PER_PAGE)
            ->get();

        $bills = (int) $sum->bills;

        return response()->json([
            'data' => $this->present($outlet, $rows),
            'meta' => ['page' => $page, 'per_page' => self::PER_PAGE, 'total' => $bills, 'last_page' => max((int) ceil($bills / self::PER_PAGE), 1), 'from' => $from, 'to' => $to],
            'summary' => [
                'bills' => $bills,
                'total' => round((float) $sum->total, 2),
                'average' => $bills ? round((float) $sum->total / $bills, 2) : 0,
                'discount' => round((float) $sum->discount, 2),
                'cash' => round((float) $sum->cash, 2),
                'card' => round((float) $sum->card, 2),
                'credit' => round((float) $sum->credit, 2),
            ],
            'cashiers' => $this->staff($outlet),
        ]);
    }

    /** One bill in full, as printed, with how it was paid. */
    public function show(Request $request, int $id): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        $sale = OutletSale::query()->where('outlet_id', $outlet->id)->find($id);
        if (!$sale) {
            return response()->json(['message' => "That bill isn't at this outlet."], 404);
        }

        $receipt = $this->receipt($sale, $outlet);
        // Older bills kept only a payment type: show their cash or card part from it.
        if ($sale->cash_amount === null && $sale->card_amount === null) {
            $paid = (float) $sale->paid_amount;
            $receipt['cash'] = $sale->payment_type === 'card' ? 0.0 : $paid;
            $receipt['card'] = $sale->payment_type === 'card' ? $paid : 0.0;
            $receipt['tendered'] = $receipt['cash'];
            $receipt['change'] = 0.0;
        }
        $receipt['note'] = $sale->notes;
        $receipt['payment'] = self::paymentKind((float) $receipt['cash'], (float) $receipt['card'], (float) $sale->balance_amount);

        return response()->json(['data' => $receipt]);
    }

    private function filtered(Outlet $outlet, array $f, string $from, string $to, bool $parts): Builder
    {
        $hasStatus = Schema::hasColumn('outlet_sales', 'status');
        $credit = 'balance_amount > 0.004';
        $paid = 'COALESCE(balance_amount,0) <= 0.004';

        $q = DB::table('outlet_sales')
            ->where('outlet_id', $outlet->id)
            ->whereDate('sale_date', '>=', $from)
            ->whereDate('sale_date', '<=', $to)
            ->when($hasStatus, fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')));

        if (!empty($f['q'])) {
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], trim($f['q'])) . '%';
            $q->where(function ($w) use ($like) {
                $w->where('sale_number', 'like', $like)
                    ->orWhere('customer_name', 'like', $like)
                    ->orWhere('notes', 'like', $like)
                    ->orWhereExists(fn ($e) => $e->from('outlet_sale_items as osi')->whereColumn('osi.outlet_sale_id', 'outlet_sales.id')
                        ->where(fn ($i) => $i->where('osi.item_name', 'like', $like)->orWhere('osi.item_code', 'like', $like)));
                if (Schema::hasTable('outlet_loyalty_customers')) {
                    $w->orWhereIn('loyalty_customer_id', DB::table('outlet_loyalty_customers')->where('name', 'like', $like)->orWhere('phone', 'like', $like)->select('id'));
                }
            });
        }

        match ($f['payment'] ?? null) {
            'credit' => $q->whereRaw($credit),
            'split' => $parts ? $q->whereRaw($paid)->where('cash_amount', '>', 0)->where('card_amount', '>', 0) : $q->whereRaw('1 = 0'),
            'card' => $q->whereRaw($paid)->where(fn ($w) => $parts
                ? $w->where(fn ($a) => $a->where('card_amount', '>', 0)->where(fn ($c) => $c->whereNull('cash_amount')->orWhere('cash_amount', '<=', 0)))
                    ->orWhere(fn ($a) => $a->whereNull('card_amount')->whereNull('cash_amount')->where('payment_type', 'card'))
                : $w->where('payment_type', 'card')),
            'cash' => $q->whereRaw($paid)->where(fn ($w) => $parts
                ? $w->where(fn ($a) => $a->where('cash_amount', '>', 0)->where(fn ($c) => $c->whereNull('card_amount')->orWhere('card_amount', '<=', 0)))
                    ->orWhere(fn ($a) => $a->whereNull('card_amount')->whereNull('cash_amount')->where(fn ($p) => $p->whereNull('payment_type')->orWhere('payment_type', '!=', 'card')))
                : $w->where(fn ($p) => $p->whereNull('payment_type')->orWhere('payment_type', '!=', 'card'))),
            default => null,
        };

        if (!empty($f['order_type']) && Schema::hasColumn('outlet_sales', 'order_type')) {
            $q->where('order_type', $f['order_type']);
        }
        if (!empty($f['cashier'])) {
            $q->where('sold_by', (int) $f['cashier']);
        }
        if (isset($f['min'])) {
            $q->where('total_amount', '>=', (float) $f['min']);
        }
        if (isset($f['max'])) {
            $q->where('total_amount', '<=', (float) $f['max']);
        }

        return $q;
    }

    private static function paymentKind(float $cash, float $card, float $balance): string
    {
        if ($balance > 0.004) {
            return 'credit';
        }
        if ($cash > 0.004 && $card > 0.004) {
            return 'split';
        }

        return $card > 0.004 ? 'card' : 'cash';
    }

    private function present(Outlet $outlet, $rows): array
    {
        $staff = collect($this->staff($outlet))->keyBy('id');
        $loyalty = Schema::hasTable('outlet_loyalty_customers')
            ? DB::table('outlet_loyalty_customers')->whereIn('id', $rows->pluck('loyalty_customer_id')->filter()->unique())->pluck('name', 'id')
            : collect();
        $items = DB::table('outlet_sale_items')->whereIn('outlet_sale_id', $rows->pluck('id'))
            ->groupBy('outlet_sale_id')->selectRaw('outlet_sale_id, COUNT(*) as line_count, COALESCE(SUM(quantity),0) as qty')->get()->keyBy('outlet_sale_id');

        return $rows->map(function ($s) use ($staff, $loyalty, $items) {
            $hasParts = isset($s->cash_amount) || isset($s->card_amount);
            $paid = (float) $s->paid_amount;
            $cash = $hasParts ? (float) ($s->cash_amount ?? 0) : ($s->payment_type === 'card' ? 0.0 : $paid);
            $card = $hasParts ? (float) ($s->card_amount ?? 0) : ($s->payment_type === 'card' ? $paid : 0.0);
            $balance = max((float) $s->balance_amount, 0);
            $who = $staff->get($s->sold_by);

            return [
                'id' => (int) $s->id,
                'number' => $s->sale_number,
                'sold_at' => Carbon::parse($s->sale_date)->toIso8601String(),
                'cashier' => $who['name'] ?? '—',
                'counter' => $who['counter'] ?? null,
                'customer' => ($s->loyalty_customer_id ? $loyalty->get($s->loyalty_customer_id) : null) ?: ($s->customer_name ?: 'Walk-in'),
                'order_type' => $s->order_type ?? null,
                'note' => $s->notes ?? null,
                'items' => (int) ($items[$s->id]->line_count ?? 0),
                'quantity' => round((float) ($items[$s->id]->qty ?? 0), 3),
                'discount' => round((float) ($s->discount_amount ?? 0), 2),
                'amount' => round((float) $s->total_amount, 2),
                'cash' => round($cash, 2),
                'card' => round($card, 2),
                'balance' => round($balance, 2),
                'payment' => self::paymentKind($cash, $card, $balance),
            ];
        })->values()->all();
    }

    /** Who can have sold here: the outlet login and its cashiers (for the cashier filter). */
    private function staff(Outlet $outlet): array
    {
        $list = [];
        if ($outlet->user_id) {
            $list[] = ['id' => (int) $outlet->user_id, 'name' => 'Outlet login', 'counter' => null];
        }
        foreach ($outlet->cashiers()->orderBy('name')->get(['user_id', 'name', 'counter_name']) as $c) {
            $list[] = ['id' => (int) $c->user_id, 'name' => $c->name, 'counter' => $c->counter_name];
        }
        // Anyone else who sold here (e.g. a cashier since removed).
        $known = array_column($list, 'id');
        $others = DB::table('outlet_sales')->where('outlet_id', $outlet->id)->whereNotNull('sold_by')->whereNotIn('sold_by', $known ?: [0])->distinct()->pluck('sold_by');
        foreach (User::query()->whereIn('id', $others)->get(['id', 'name']) as $u) {
            $list[] = ['id' => (int) $u->id, 'name' => $u->name, 'counter' => null];
        }

        return $list;
    }
}
