<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

/**
 * Tells the database what the current request is doing, so the bank-ledger trigger can describe each
 * balance change ("Cheque cleared · by Asela"). Only for requests that can change data.
 */
class SetLedgerContext
{
    /** Path pattern → plain description of the action. First match wins. */
    private const ACTIONS = [
        '#^accounts/grn-payment-approvals/\d+/approve#' => 'GRN supplier payment approved',
        '#^accounts/bank-reconciliation#' => 'Bank reconciliation adjustment',
        '#^cheque-registry/\d+/deposit#' => 'Cheque deposited',
        '#^cheque-registry/\d+/end-clearance#' => 'Cheque cleared',
        '#^cheque-registry/\d+/return#' => 'Cheque returned',
        '#^cheque-registry/issue#' => 'Company cheque issued',
        '#^distribution/payments/\d+/accept-main-account#' => 'Customer bank transfer accepted',
        '#^distribution/payments#' => 'Customer payment',
        '#^outlet-cash-drawer-transfers/\d+/accept#' => 'Outlet takings accepted',
        '#^main-cash-transactions/pending-outlet-transfers/\d+/accept#' => 'Outlet takings accepted',
        '#^delivery-completion-cash-transfers/\d+/accept#' => 'Delivery cash accepted',
        '#^advance-payments#' => 'Advance payment',
        '#^main-cash-transactions#' => 'Main account posting',
        '#^companies/\d+/bank-accounts#' => 'Bank account added',
        '#^companies#' => 'Bank balance edited in company settings',
        '#^purchasing/grn#' => 'GRN payment',
        '#^outlet-pos/#' => 'Outlet POS',
        '#^distribution/invoices#' => 'Invoice payment',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        if (in_array($request->method(), ['POST', 'PUT', 'PATCH', 'DELETE'], true) && DB::getDriverName() === 'mysql') {
            $path = ltrim(preg_replace('#^api/#', '', ltrim($request->path(), '/')), '/');
            $action = null;
            foreach (self::ACTIONS as $pattern => $label) {
                if (preg_match($pattern, $path)) {
                    $action = $label;
                    break;
                }
            }
            $action ??= $request->method() . ' ' . $path;
            $ref = preg_match('#/(\d+)(/|$)#', $path, $m) ? " #{$m[1]}" : '';
            $user = $request->user();
            $context = $action . $ref . ($user ? ' · by ' . $user->name : '');

            try {
                DB::statement('SET @erp_context = ?, @erp_user_id = ?, @erp_source = NULL', [mb_substr($context, 0, 480), $user?->id]);
            } catch (\Throwable) {
                // Labels are a convenience; never block the request.
            }
        }

        return $next($request);
    }
}
