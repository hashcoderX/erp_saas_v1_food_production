<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;

/**
 * Outlet expenses (/outlet-pos, Expenses): the outlet's running costs, such as rent, electricity, water,
 * cleaning and repairs.
 *
 * An expense is paid from one of three places:
 *  - drawer: cash out of today's cash drawer. It lowers the cash expected at closing, so it must be today,
 *    with the drawer open and enough cash in it.
 *  - bank: a bank transfer or cheque.
 *  - head_office: head office paid it (e.g. the landlord is paid centrally); the outlet records it so its
 *    costs are complete.
 * Rent and utility bills say which month they are for, so a missing or doubled month is easy to spot.
 * A mistake is voided with a reason (only on the day it was recorded); nothing is deleted.
 */
class OutletPosExpensesController extends OutletPosSaleController
{
    public const CATEGORIES = [
        'rent' => 'Rent',
        'electricity' => 'Electricity',
        'water' => 'Water',
        'phone_internet' => 'Phone & internet',
        'transport' => 'Transport',
        'cleaning' => 'Cleaning',
        'repairs' => 'Repairs & maintenance',
        'supplies' => 'Shop supplies',
        'staff_welfare' => 'Staff meals & welfare',
        'licences' => 'Licences & local taxes',
        'other' => 'Other',
    ];

    /** Bills that are for a month: the month is asked for (and needed for rent). */
    public const MONTHLY = ['rent', 'electricity', 'water', 'phone_internet'];

    public const PAID_FROM = ['drawer' => 'Cash from the drawer', 'bank' => 'Bank transfer or cheque', 'head_office' => 'Paid by head office'];

    public static function categoryLabel(string $key): string
    {
        return self::CATEGORIES[$key] ?? ucfirst(str_replace('_', ' ', $key));
    }

    public function index(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!Schema::hasTable('outlet_expenses')) {
            return response()->json(['message' => 'Expenses are not set up yet. Ask the administrator to update the system.'], 503);
        }

        $validator = Validator::make($request->all(), [
            'from' => 'nullable|date_format:Y-m-d',
            'to' => 'nullable|date_format:Y-m-d',
            'category' => 'nullable|in:' . implode(',', array_keys(self::CATEGORIES)),
            'paid_from' => 'nullable|in:' . implode(',', array_keys(self::PAID_FROM)),
            'status' => 'nullable|in:recorded,void,all',
            'q' => 'nullable|string|max:60',
            'page' => 'nullable|integer|min:1',
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $from = $request->input('from') ?: now()->startOfMonth()->toDateString();
        $to = $request->input('to') ?: now()->toDateString();
        if ($from > $to) {
            [$from, $to] = [$to, $from];
        }
        $status = $request->input('status', 'recorded');

        $base = DB::table('outlet_expenses')
            ->where('outlet_id', $outlet->id)
            ->whereBetween('expense_date', [$from, $to])
            ->when($request->filled('category'), fn ($q) => $q->where('category', $request->input('category')))
            ->when($request->filled('paid_from'), fn ($q) => $q->where('paid_from', $request->input('paid_from')))
            ->when($request->filled('q'), function ($q) use ($request) {
                $term = '%' . trim((string) $request->input('q')) . '%';
                $q->where(fn ($w) => $w->where('reference', 'like', $term)->orWhere('payee', 'like', $term)
                    ->orWhere('description', 'like', $term)->orWhere('payment_reference', 'like', $term));
            });

        $list = (clone $base)->when($status !== 'all', fn ($q) => $q->where('status', $status));
        $total = (clone $list)->count();
        $page = max(1, (int) $request->input('page', 1));
        $rows = (clone $list)->orderByDesc('expense_date')->orderByDesc('id')->forPage($page, 25)->get();

        $recorded = (clone $base)->where('status', 'recorded');
        $byCategory = (clone $recorded)->groupBy('category')->selectRaw('category, COUNT(*) as n, SUM(amount) as amount')->get()
            ->map(fn ($r) => ['category' => $r->category, 'label' => self::categoryLabel($r->category), 'count' => (int) $r->n, 'amount' => round((float) $r->amount, 2)])
            ->sortByDesc('amount')->values();
        $byPaidFrom = (clone $recorded)->groupBy('paid_from')->selectRaw('paid_from, SUM(amount) as amount')->pluck('amount', 'paid_from');

        // This month's rent: recorded or not (the most common thing to forget).
        $month = now()->format('Y-m');
        $rent = DB::table('outlet_expenses')->where('outlet_id', $outlet->id)->where('category', 'rent')->where('status', 'recorded')->where('period', $month);
        $lastRent = DB::table('outlet_expenses')->where('outlet_id', $outlet->id)->where('category', 'rent')->where('status', 'recorded')
            ->orderByDesc('period')->orderByDesc('expense_date')->first(['amount', 'period', 'payee']);

        $drawerCash = app(OutletPosDrawerController::class)->cashNow($outlet->id);

        return response()->json([
            'data' => $this->present($rows),
            'meta' => ['page' => $page, 'per_page' => 25, 'total' => $total, 'pages' => max(1, (int) ceil($total / 25))],
            'summary' => [
                'from' => $from,
                'to' => $to,
                'total' => round((float) (clone $recorded)->sum('amount'), 2),
                'count' => (clone $recorded)->count(),
                'by_category' => $byCategory,
                'by_paid_from' => collect(self::PAID_FROM)->map(fn ($label, $k) => round((float) ($byPaidFrom[$k] ?? 0), 2)),
                'voided' => (clone $base)->where('status', 'void')->count(),
            ],
            'today' => [
                'drawer_open' => $drawerCash !== null,
                'cash_in_drawer' => $drawerCash,
                'paid_from_drawer' => round((float) OutletPosDrawerController::drawerExpenses($outlet->id, now()->toDateString())->sum('amount'), 2),
            ],
            'rent' => [
                'month' => $month,
                'recorded' => (clone $rent)->exists(),
                'amount' => round((float) (clone $rent)->sum('amount'), 2),
                'last' => $lastRent ? ['amount' => round((float) $lastRent->amount, 2), 'period' => $lastRent->period, 'payee' => $lastRent->payee] : null,
            ],
            'options' => [
                'categories' => collect(self::CATEGORIES)->map(fn ($label, $key) => ['key' => $key, 'label' => $label, 'monthly' => in_array($key, self::MONTHLY, true)])->values(),
                'paid_from' => collect(self::PAID_FROM)->map(fn ($label, $key) => ['key' => $key, 'label' => $label])->values(),
            ],
            'outlet' => ['business_model' => $outlet->business_model],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        if (!Schema::hasTable('outlet_expenses')) {
            return response()->json(['message' => 'Expenses are not set up yet. Ask the administrator to update the system.'], 503);
        }

        $validator = Validator::make($request->all(), [
            'category' => 'required|in:' . implode(',', array_keys(self::CATEGORIES)),
            'amount' => 'required|numeric|gt:0|max:100000000',
            'expense_date' => 'required|date_format:Y-m-d|before_or_equal:today|after:' . now()->subYear()->toDateString(),
            'period' => 'nullable|date_format:Y-m',
            'paid_from' => 'required|in:' . implode(',', array_keys(self::PAID_FROM)),
            'payee' => 'nullable|string|max:120',
            'description' => 'nullable|string|max:255',
            'payment_reference' => 'nullable|string|max:60',
            'client_ref' => 'nullable|string|max:64',
            'allow_second' => 'nullable|boolean',
        ], [
            'amount.gt' => 'Enter the amount paid.',
            'expense_date.before_or_equal' => "That day hasn't happened yet.",
            'expense_date.after' => 'That date is more than a year ago.',
        ]);
        if ($validator->fails()) {
            return response()->json(['message' => $validator->errors()->first(), 'errors' => $validator->errors()], 422);
        }
        $in = $validator->validated();
        $category = $in['category'];
        $amount = round((float) $in['amount'], 2);
        $period = in_array($category, self::MONTHLY, true) ? ($in['period'] ?? null) : null;
        $payee = trim((string) ($in['payee'] ?? '')) ?: null;
        $description = trim((string) ($in['description'] ?? '')) ?: null;

        if ($category === 'rent' && !$period) {
            return response()->json(['message' => 'Say which month the rent is for.'], 422);
        }
        if ($category === 'other' && !$description) {
            return response()->json(['message' => 'Say what the expense was for.'], 422);
        }
        $clientRef = $in['client_ref'] ?? null;

        return DB::transaction(function () use ($request, $outlet, $in, $category, $amount, $period, $payee, $description, $clientRef) {
            // One expense at a time per outlet, so the drawer check sees every payment.
            Outlet::query()->whereKey($outlet->id)->lockForUpdate()->first();

            if ($clientRef) {
                $same = DB::table('outlet_expenses')->where('outlet_id', $outlet->id)->where('client_ref', $clientRef)->first();
                if ($same) {
                    return response()->json(['message' => 'Already saved.', 'data' => $this->present(collect([$same]))->first()]);
                }
            }

            if ($in['paid_from'] === 'drawer') {
                if ($in['expense_date'] !== now()->toDateString()) {
                    return response()->json(['message' => "Cash from the drawer can only be today's. For an earlier day, choose bank or head office."], 422);
                }
                $cash = app(OutletPosDrawerController::class)->cashNow($outlet->id);
                if ($cash === null) {
                    return response()->json(['message' => 'Open the cash drawer before paying from it.'], 422);
                }
                if ($amount > $cash + 0.004) {
                    return response()->json(['message' => 'Only Rs ' . number_format(max($cash, 0), 2) . ' should be in the drawer. Pay the rest another way.'], 422);
                }
            }

            // The same month's bill twice is usually a mistake; it needs a second "yes".
            if ($period && empty($in['allow_second'])) {
                $already = DB::table('outlet_expenses')->where('outlet_id', $outlet->id)->where('category', $category)
                    ->where('period', $period)->where('status', 'recorded')->first(['reference', 'amount']);
                if ($already) {
                    return response()->json([
                        'message' => self::categoryLabel($category) . ' for ' . Carbon::parse("{$period}-01")->format('F Y')
                            . " is already recorded ({$already->reference}, Rs " . number_format((float) $already->amount, 2) . '). Save it again only if this is a second payment.',
                        'duplicate' => true,
                    ], 409);
                }
            }

            $now = now();
            $id = DB::table('outlet_expenses')->insertGetId([
                'outlet_id' => $outlet->id,
                'reference' => $this->newReference($outlet->code),
                'client_ref' => $clientRef,
                'category' => $category,
                'payee' => $payee ? mb_substr($payee, 0, 120) : null,
                'description' => $description,
                'amount' => $amount,
                'expense_date' => $in['expense_date'],
                'period' => $period,
                'paid_from' => $in['paid_from'],
                'payment_reference' => trim((string) ($in['payment_reference'] ?? '')) ?: null,
                'business_model' => $outlet->business_model,
                'status' => 'recorded',
                'recorded_by' => $request->user()->id,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $saved = $this->present(DB::table('outlet_expenses')->where('id', $id)->get())->first();

            return response()->json([
                'message' => "{$saved['category_label']} of Rs " . number_format($amount, 2) . " saved ({$saved['reference']})."
                    . ($in['paid_from'] === 'drawer' ? ' Take the cash out of the drawer.' : ''),
                'data' => $saved,
            ], 201);
        });
    }

    /** Void a mistake. Only on the day it was recorded, and for drawer cash only while the drawer is still open. */
    public function void(Request $request, int $id): JsonResponse
    {
        $outlet = Outlet::forPosUser($request->user());
        if (!$outlet) {
            return $this->notOutletStaff();
        }
        $reason = trim((string) $request->input('reason', ''));
        if ($reason === '' || mb_strlen($reason) > 255) {
            return response()->json(['message' => 'Say why it is being voided (up to 255 characters).'], 422);
        }

        return DB::transaction(function () use ($request, $outlet, $id, $reason) {
            $x = DB::table('outlet_expenses')->where('id', $id)->where('outlet_id', $outlet->id)->lockForUpdate()->first();
            if (!$x) {
                return response()->json(['message' => 'Expense not found.'], 404);
            }
            if ($x->status === 'void') {
                return response()->json(['message' => 'It is already void.'], 422);
            }
            if (Carbon::parse($x->created_at)->toDateString() !== now()->toDateString()) {
                return response()->json(['message' => 'Only expenses recorded today can be voided here. Ask head office to correct an older one.'], 422);
            }
            if ($x->paid_from === 'drawer' && app(OutletPosDrawerController::class)->cashNow($outlet->id) === null) {
                return response()->json(['message' => 'The drawer has been closed, so this cash payment can no longer be voided here.'], 422);
            }

            DB::table('outlet_expenses')->where('id', $id)->update([
                'status' => 'void',
                'voided_by' => $request->user()->id,
                'voided_at' => now(),
                'void_reason' => $reason,
                'updated_at' => now(),
            ]);

            return response()->json([
                'message' => "{$x->reference} voided." . ($x->paid_from === 'drawer' ? ' Put the cash back in the drawer.' : ''),
                'data' => $this->present(DB::table('outlet_expenses')->where('id', $id)->get())->first(),
            ]);
        });
    }

    private function present($rows)
    {
        $ids = $rows->flatMap(fn ($r) => [$r->recorded_by, $r->voided_by])->filter()->unique();
        $names = $ids->isEmpty() ? collect() : DB::table('users')->whereIn('id', $ids)->pluck('name', 'id');

        return $rows->map(fn ($r) => [
            'id' => (int) $r->id,
            'reference' => $r->reference,
            'category' => $r->category,
            'category_label' => self::categoryLabel((string) $r->category),
            'payee' => $r->payee,
            'description' => $r->description,
            'amount' => round((float) $r->amount, 2),
            'expense_date' => Carbon::parse($r->expense_date)->toDateString(),
            'period' => $r->period,
            'paid_from' => $r->paid_from,
            'paid_from_label' => self::PAID_FROM[$r->paid_from] ?? $r->paid_from,
            'payment_reference' => $r->payment_reference,
            'status' => $r->status,
            'recorded_by' => $names[$r->recorded_by ?? ''] ?? null,
            'recorded_at' => Carbon::parse($r->created_at)->toIso8601String(),
            'voided_by' => $names[$r->voided_by ?? ''] ?? null,
            'voided_at' => $r->voided_at ? Carbon::parse($r->voided_at)->toIso8601String() : null,
            'void_reason' => $r->void_reason,
            'can_void' => $r->status === 'recorded' && Carbon::parse($r->created_at)->toDateString() === now()->toDateString(),
        ])->values();
    }

    /** EXP-<outlet code>-<yymmdd>-<4 random>. */
    private function newReference(?string $code): string
    {
        $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string) $code) ?: 'OUT');
        do {
            $ref = 'EXP-' . substr($code, 0, 8) . '-' . now()->format('ymd') . '-' . strtoupper(Str::random(4));
        } while (DB::table('outlet_expenses')->where('reference', $ref)->exists());

        return $ref;
    }
}
