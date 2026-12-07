<?php

namespace App\Http\Controllers;

use App\Models\Outlet;
use App\Models\OutletStockReturn;
use App\Models\StockTransfer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The ERP's look at one outlet (Outlets → Overview → click an outlet): its details and team, how its business
 * is going, its stock, its expenses and its returns and waste.
 *
 * The figures come from the same report code the outlet's POS uses, run for the chosen outlet, so the ERP
 * and the outlet always see the same numbers. Outlet logins can't reach this (outlets/* is ERP-only).
 *
 *  GET outlets/{id}/overview?section=summary&from&to          everything at a glance
 *  GET outlets/{id}/overview?section=sales|stock|cash|returns&report=…&from&to&…   one report, as the POS has it
 */
class OutletOverviewController extends Controller
{
    private const SECTIONS = [
        'sales' => [OutletPosReportsController::class, 'sales'],
        'stock' => [OutletPosStockReportsController::class, 'index'],
        'cash' => [OutletPosCashReportsController::class, 'index'],
        'returns' => [OutletPosWasteReportsController::class, 'index'],
        'balance' => [OutletPosBalanceSheetController::class, 'index'],
        'pnl' => [OutletPosProfitLossController::class, 'index'],
    ];

    public function show(Request $request, int $outlet): JsonResponse
    {
        $model = Outlet::with('user:id,name,email')->find($outlet);
        if (!$model) {
            return response()->json(['message' => 'Outlet not found.'], 404);
        }
        $section = (string) $request->query('section', 'summary');

        if (isset(self::SECTIONS[$section])) {
            $params = collect($request->query())->except(['section'])->all();

            return $this->run($model, $section, $params, $request);
        }
        if ($section !== 'summary') {
            return response()->json(['message' => 'Unknown section.'], 422);
        }

        $period = ['from' => (string) $request->query('from', now()->startOfMonth()->toDateString()), 'to' => (string) $request->query('to', now()->toDateString())];
        $today = ['from' => now()->toDateString(), 'to' => now()->toDateString()];

        $parts = [
            'sales' => $this->data($model, 'sales', $period + ['report' => 'overview'], $request),
            'today' => $this->data($model, 'cash', $today + ['report' => 'daily'], $request),
            'stock' => $this->data($model, 'stock', ['report' => 'on_hand'], $request),
            'reorder' => $this->data($model, 'stock', ['report' => 'reorder'], $request),
            'cash' => $this->data($model, 'cash', $period + ['report' => 'overview'], $request),
            'rent' => $this->data($model, 'cash', ['report' => 'monthly', 'from' => now()->subMonths(2)->startOfMonth()->toDateString(), 'to' => now()->toDateString()], $request),
            'returns' => $this->data($model, 'returns', $period + ['report' => 'overview'], $request),
        ];
        foreach ($parts as $key => $part) {
            if ($part === null) {
                return response()->json(['message' => "Couldn't load the outlet's {$key} figures."], 500);
            }
        }

        return response()->json(['data' => [
            'outlet' => $this->profile($model),
            'from' => $parts['sales']['from'],
            'to' => $parts['sales']['to'],
            'generated_at' => now()->toIso8601String(),
            'today' => ($parts['today']['rows'][0] ?? null),
            'sales' => array_intersect_key($parts['sales'], array_flip(['totals', 'previous', 'series', 'top_items', 'mix', 'busiest'])),
            'stock' => ['summary' => $parts['stock']['summary'], 'low' => array_values(array_filter($parts['stock']['rows'], fn ($r) => $r['level'] !== 'ok'))],
            'reorder' => $parts['reorder']['summary'],
            'cash' => array_intersect_key($parts['cash'], array_flip(['summary', 'previous', 'by_category', 'by_paid_from'])),
            'rent' => ['rows' => $parts['rent']['rows'], 'summary' => $parts['rent']['summary']],
            'returns' => array_intersect_key($parts['returns'], array_flip(['summary', 'by_reason', 'by_waste_reason', 'top_items'])),
            'pending' => $this->pending($model),
        ]]);
    }

    /** Runs one of the POS reports for this outlet and returns its response as it is. */
    private function run(Outlet $outlet, string $section, array $params, Request $parent): JsonResponse
    {
        [$class, $method] = self::SECTIONS[$section];
        $sub = Request::create('/outlet-overview', 'GET', $params);
        $sub->setUserResolver(fn () => $parent->user());
        $sub->attributes->set('report_outlet', $outlet);

        return app($class)->{$method}($sub);
    }

    private function data(Outlet $outlet, string $section, array $params, Request $parent): ?array
    {
        $res = $this->run($outlet, $section, $params, $parent);

        return $res->getStatusCode() === 200 ? ($res->getData(true)['data'] ?? null) : null;
    }

    private function profile(Outlet $o): array
    {
        $cashiers = Schema::hasTable('outlet_cashiers')
            ? DB::table('outlet_cashiers as c')->leftJoin('users as u', 'u.id', '=', 'c.user_id')->where('c.outlet_id', $o->id)->orderBy('c.counter_name')
                ->get(['c.id', 'c.name', 'c.counter_name', 'c.status', 'c.pos_device', 'c.printer_paper', 'c.has_cash_drawer', 'c.has_barcode_scanner', 'u.email'])
                ->map(fn ($c) => [
                    'id' => (int) $c->id, 'name' => $c->name, 'counter' => $c->counter_name, 'status' => $c->status, 'email' => $c->email,
                    'device' => $c->pos_device, 'printer' => $c->printer_paper, 'cash_drawer' => (bool) $c->has_cash_drawer, 'scanner' => (bool) $c->has_barcode_scanner,
                ])->values()
            : collect();

        return [
            'id' => $o->id,
            'name' => $o->name,
            'code' => $o->code,
            'status' => $o->status,
            'business_model' => $o->business_model,
            'discount_percent' => $o->supplyDiscount(),
            'payment_terms' => $o->payment_terms,
            'credit_days' => $o->credit_days,
            'manager_name' => $o->manager_name,
            'email' => $o->email,
            'phone' => $o->phone,
            'address' => $o->address,
            'created_at' => $o->created_at?->toIso8601String(),
            'login' => $o->user ? ['name' => $o->user->name, 'email' => $o->user->email] : null,
            'cashiers' => $cashiers->all(),
        ];
    }

    /** Things waiting on someone: deliveries not checked in, returns not counted, cash not accepted. */
    private function pending(Outlet $o): array
    {
        return [
            'deliveries' => StockTransfer::tracksReceiving()
                ? (int) DB::table('stock_transfers')->where('outlet_id', $o->id)->where('status', StockTransfer::PENDING)->distinct()->count('transfer_reference')
                : 0,
            'returns' => OutletStockReturn::tableExists()
                ? (int) DB::table('outlet_stock_returns')->where('outlet_id', $o->id)->where('status', OutletStockReturn::PENDING)->count()
                : 0,
            'handovers' => Schema::hasTable('outlet_cash_drawer_transfers')
                ? (int) DB::table('outlet_cash_drawer_transfers')->where('outlet_id', $o->id)->where('status', 'pending')->count()
                : 0,
            'handover_amount' => Schema::hasTable('outlet_cash_drawer_transfers')
                ? round((float) DB::table('outlet_cash_drawer_transfers')->where('outlet_id', $o->id)->where('status', 'pending')->sum('amount'), 2)
                : 0,
        ];
    }
}
