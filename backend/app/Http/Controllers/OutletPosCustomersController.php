<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use Illuminate\Database\Query\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

/**
 * Customers (/outlet-pos, Customers): the outlet's loyalty customers, with filters, what each has spent,
 * their points, what they owe on credit and when they last came in; one customer's bills; and adding or
 * changing a customer.
 *
 * Spending, visits and credit are worked out from the bills, so they always match the Bills page. The
 * points balance is the one kept on the customer (points are added as bills are paid).
 */
class OutletPosCustomersController extends OutletPosSaleController
{
    private const PER_PAGE = 25;
    private const LAPSED_DAYS = 30;

    public function index(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!Schema::hasTable('outlet_loyalty_customers')) {
            return response()->json(['message' => 'Loyalty customers are not set up on this system yet.'], 503);
        }

        $validator = Validator::make($request->all(), [
            'q' => ['nullable', 'string', 'max:80'],
            'status' => ['nullable', Rule::in(['active', 'inactive'])],
            'show' => ['nullable', Rule::in(['owes', 'birthday', 'lapsed', 'new', 'never'])],
            'sort' => ['nullable', Rule::in(['last_visit', 'spent', 'points', 'owes', 'name', 'newest'])],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $f = $validator->validated();

        $query = $this->filtered($outlet, $f);
        $total = (clone $query)->count();
        $sort = $f['sort'] ?? 'last_visit';
        $page = (int) ($f['page'] ?? 1);

        $rows = (clone $query)
            ->when($sort === 'last_visit', fn ($q) => $q->orderByRaw('st.last_visit IS NULL')->orderByDesc('st.last_visit'))
            ->when($sort === 'spent', fn ($q) => $q->orderByDesc(DB::raw('COALESCE(st.spent,0)')))
            ->when($sort === 'points', fn ($q) => $q->orderByDesc('c.points_balance'))
            ->when($sort === 'owes', fn ($q) => $q->orderByDesc(DB::raw('COALESCE(st.owes,0)')))
            ->when($sort === 'name', fn ($q) => $q->orderBy('c.name'))
            ->when($sort === 'newest', fn ($q) => $q->orderByDesc('c.created_at'))
            ->orderByDesc('c.id')
            ->offset(($page - 1) * self::PER_PAGE)
            ->limit(self::PER_PAGE)
            ->get();

        return response()->json([
            'data' => $rows->map(fn ($r) => $this->present($r))->values(),
            'meta' => ['page' => $page, 'per_page' => self::PER_PAGE, 'total' => $total, 'last_page' => max((int) ceil($total / self::PER_PAGE), 1)],
            'summary' => $this->summary($outlet),
        ]);
    }

    /** One customer, with their latest bills. */
    public function show(Request $request, int $id): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        $row = $this->filtered($outlet, [])->where('c.id', $id)->first();
        if (!$row) {
            return response()->json(['message' => "That customer isn't registered at this outlet."], 404);
        }

        $bills = DB::table('outlet_sales')
            ->where('outlet_id', $outlet->id)
            ->where('loyalty_customer_id', $id)
            ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->orderByDesc('sale_date')->orderByDesc('id')
            ->limit(20)
            ->get(['id', 'sale_number', 'sale_date', 'total_amount', 'balance_amount', 'loyalty_points_awarded', 'payment_type'])
            ->map(fn ($s) => [
                'id' => (int) $s->id,
                'number' => $s->sale_number,
                'sold_at' => Carbon::parse($s->sale_date)->toIso8601String(),
                'amount' => round((float) $s->total_amount, 2),
                'owes' => round(max((float) $s->balance_amount, 0), 2),
                'points' => round((float) ($s->loyalty_points_awarded ?? 0), 2),
            ]);

        return response()->json(['data' => $this->present($row) + ['bills' => $bills]]);
    }

    public function store(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        $validator = Validator::make($request->all(), $this->rules(), $this->messages());
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = $this->clean($validator->validated());
        if ($this->phoneTaken($outlet->id, $input['phone'])) {
            return response()->json(['message' => 'A customer with this phone number is already registered here.'], 422);
        }

        $id = DB::transaction(function () use ($outlet, $request, $input) {
            Outlet::query()->whereKey($outlet->id)->lockForUpdate()->first();
            $now = now();

            return DB::table('outlet_loyalty_customers')->insertGetId($input + [
                'outlet_id' => $outlet->id,
                'customer_code' => $this->nextCode($outlet),
                'points_balance' => 0,
                'total_visits' => 0,
                'total_spent' => 0,
                'status' => 'active',
                'created_by' => $request->user()->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        });

        $row = $this->filtered($outlet, [])->where('c.id', $id)->first();

        return response()->json(['data' => $this->present($row), 'message' => "{$input['name']} is registered."], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        $existing = DB::table('outlet_loyalty_customers')->where('outlet_id', $outlet->id)->where('id', $id)->first();
        if (!$existing) {
            return response()->json(['message' => "That customer isn't registered at this outlet."], 404);
        }
        $validator = Validator::make($request->all(), $this->rules(true), $this->messages());
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $input = $this->clean($validator->validated());
        if (isset($input['phone']) && $input['phone'] !== $existing->phone && $this->phoneTaken($outlet->id, $input['phone'])) {
            return response()->json(['message' => 'A customer with this phone number is already registered here.'], 422);
        }

        DB::table('outlet_loyalty_customers')->where('id', $id)->update($input + ['updated_at' => now()]);
        $row = $this->filtered($outlet, [])->where('c.id', $id)->first();

        return response()->json(['data' => $this->present($row), 'message' => 'Customer updated.']);
    }

    // ---------------------------------------------------------------------------------------------

    /** Customers of this outlet joined with what their bills add up to. */
    private function filtered(Outlet $outlet, array $f): Builder
    {
        $stats = DB::table('outlet_sales')
            ->where('outlet_id', $outlet->id)
            ->whereNotNull('loyalty_customer_id')
            ->when(Schema::hasColumn('outlet_sales', 'status'), fn ($q) => $q->where(fn ($w) => $w->whereNull('status')->orWhere('status', '!=', 'cancelled')))
            ->groupBy('loyalty_customer_id')
            ->selectRaw('loyalty_customer_id, COUNT(*) as visit_count, COALESCE(SUM(total_amount),0) as spent,
                COALESCE(SUM(CASE WHEN balance_amount > 0 THEN balance_amount ELSE 0 END),0) as owes, MAX(sale_date) as last_visit');

        $q = DB::table('outlet_loyalty_customers as c')
            ->leftJoinSub($stats, 'st', fn ($j) => $j->on('st.loyalty_customer_id', '=', 'c.id'))
            ->where('c.outlet_id', $outlet->id)
            ->select('c.*', 'st.visit_count', 'st.spent', 'st.owes', 'st.last_visit');

        if (!empty($f['q'])) {
            $like = '%' . str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], trim($f['q'])) . '%';
            $q->where(fn ($w) => $w->where('c.name', 'like', $like)->orWhere('c.phone', 'like', $like)
                ->orWhere('c.customer_code', 'like', $like)->orWhere('c.email', 'like', $like));
        }
        if (!empty($f['status'])) {
            $q->where('c.status', $f['status']);
        }

        $month = (int) now()->format('n');
        match ($f['show'] ?? null) {
            'owes' => $q->whereRaw('st.owes > 0.004'),
            'birthday' => $q->whereNotNull('c.birthday')->whereMonth('c.birthday', $month),
            'lapsed' => $q->whereNotNull('st.last_visit')->where('st.last_visit', '<', now()->subDays(self::LAPSED_DAYS)),
            'new' => $q->where('c.created_at', '>=', now()->subDays(30)),
            'never' => $q->whereNull('st.last_visit'),
            default => null,
        };

        return $q;
    }

    private function present(object $r): array
    {
        $birthday = $r->birthday ? Carbon::parse($r->birthday) : null;

        return [
            'id' => (int) $r->id,
            'code' => $r->customer_code,
            'name' => $r->name,
            'phone' => $r->phone,
            'email' => $r->email,
            'birthday' => $birthday?->toDateString(),
            'birthday_this_month' => $birthday !== null && $birthday->month === (int) now()->format('n'),
            'notes' => $r->notes,
            'status' => $r->status,
            'joined_at' => $r->created_at ? Carbon::parse($r->created_at)->toIso8601String() : null,
            'points' => round((float) $r->points_balance, 2),
            'visits' => (int) ($r->visit_count ?? 0),
            'spent' => round((float) ($r->spent ?? 0), 2),
            'average' => ($r->visit_count ?? 0) > 0 ? round((float) $r->spent / (int) $r->visit_count, 2) : 0,
            'owes' => round((float) ($r->owes ?? 0), 2),
            'last_visit' => $r->last_visit ? Carbon::parse($r->last_visit)->toIso8601String() : null,
        ];
    }

    /** Figures for the whole outlet, whatever the filters. */
    private function summary(Outlet $outlet): array
    {
        $all = $this->filtered($outlet, []);
        $month = (int) now()->format('n');

        return [
            'customers' => (clone $all)->count(),
            'active' => (clone $all)->where('c.status', 'active')->count(),
            'points' => round((float) (clone $all)->sum('c.points_balance'), 2),
            'owes' => round((float) (clone $all)->sum('st.owes'), 2),
            'owing_customers' => (clone $all)->whereRaw('st.owes > 0.004')->count(),
            'birthdays' => (clone $all)->whereNotNull('c.birthday')->whereMonth('c.birthday', $month)->count(),
            'new' => (clone $all)->where('c.created_at', '>=', now()->subDays(30))->count(),
            'lapsed' => (clone $all)->whereNotNull('st.last_visit')->where('st.last_visit', '<', now()->subDays(self::LAPSED_DAYS))->count(),
            'never' => (clone $all)->whereNull('st.last_visit')->count(),
        ];
    }

    private function rules(bool $updating = false): array
    {
        $need = $updating ? 'sometimes' : 'required';

        return [
            'name' => [$need, 'string', 'max:255', 'regex:/\S/'],
            'phone' => [$need, 'string', 'max:50', 'regex:/^[0-9+\s()-]{7,}$/'],
            'email' => ['sometimes', 'nullable', 'email', 'max:255'],
            'birthday' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before:today'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:255'],
            'status' => $updating ? ['sometimes', Rule::in(['active', 'inactive'])] : ['prohibited'],
        ];
    }

    private function messages(): array
    {
        return [
            'name.required' => "Enter the customer's name.",
            'name.regex' => "Enter the customer's name.",
            'phone.required' => "Enter the customer's phone number.",
            'phone.regex' => 'Enter a phone number with at least 7 digits.',
            'email.email' => 'That email address does not look right.',
            'birthday.before' => 'The birthday must be in the past.',
        ];
    }

    private function clean(array $input): array
    {
        foreach (['name', 'phone', 'email', 'notes'] as $k) {
            if (array_key_exists($k, $input)) {
                $input[$k] = trim((string) $input[$k]) ?: null;
            }
        }

        return $input;
    }

    private function phoneTaken(int $outletId, ?string $phone): bool
    {
        return $phone !== null && DB::table('outlet_loyalty_customers')->where('outlet_id', $outletId)->where('phone', $phone)->exists();
    }

    /** LC-<outlet code>-0001, the next free number. */
    private function nextCode(Outlet $outlet): string
    {
        $n = (int) DB::table('outlet_loyalty_customers')->where('outlet_id', $outlet->id)->count() + 1;
        do {
            $code = sprintf('LC-%s-%04d', strtoupper((string) $outlet->code), $n++);
        } while (DB::table('outlet_loyalty_customers')->where('outlet_id', $outlet->id)->where('customer_code', $code)->exists());

        return $code;
    }
}
