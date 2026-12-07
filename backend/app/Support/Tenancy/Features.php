<?php

namespace App\Support\Tenancy;

use App\Models\Platform\Plan;
use App\Models\Platform\Tenant;

/**
 * The ERP modules a plan can include, one per item in the ERP's main menu.
 *
 * A company gets its plan's features, then any per-company overrides set by the platform team.
 * When a feature is off: its menu item is hidden in the ERP, and the API refuses changes (POST/PUT/PATCH/DELETE)
 * under its API paths. Reading stays allowed, because other modules look up each other's records
 * (for example production reads stock items).
 *
 * Login, users and roles, company settings, dashboard, reports, notifications and settings are always on.
 */
final class Features
{
    public const CATALOGUE = [
        'hrm' => ['label' => 'HRM & payroll', 'description' => 'Employees, attendance, leave, payroll, recruitment and EPF/ETF returns.', 'api' => ['hr'], 'pages' => ['/dashboard/hrm']],
        'production' => ['label' => 'Production', 'description' => 'Recipes, batches, production runs and quality control.', 'api' => ['production'], 'pages' => ['/dashboard/production']],
        'stock' => ['label' => 'Stock', 'description' => 'Items, stores, stock balances and movements.', 'api' => ['stock'], 'pages' => ['/dashboard/stock']],
        'purchasing' => ['label' => 'Purchasing', 'description' => 'Suppliers, purchase orders and goods received notes.', 'api' => ['purchasing'], 'pages' => ['/dashboard/purchasing']],
        'orders' => ['label' => 'Orders', 'description' => 'Customer order processing and tracking.', 'api' => ['orders'], 'pages' => ['/dashboard/orders']],
        'distribution' => ['label' => 'Distribution', 'description' => 'Distribution customers, invoices, returns, payments and sales targets.', 'api' => ['distribution', 'sales-targets', 'delivery-cash-transactions', 'delivery-completion-cash-transfers'], 'pages' => ['/dashboard/distribution']],
        'vehicle-loading' => ['label' => 'Vehicle loading', 'description' => 'Load planning, routes and load completion.', 'api' => ['vehicle-loading'], 'pages' => ['/dashboard/vehicle-loading']],
        'outlets' => ['label' => 'Outlets & POS', 'description' => 'Outlets, outlet stock and the point-of-sale screen.', 'api' => ['outlets', 'outlet-pos', 'outlet-cash-drawer-transfers'], 'pages' => ['/dashboard/outlets', '/outlet-pos']],
        'accounts' => ['label' => 'Accounts', 'description' => 'Cash, bank, cheques, petty cash, general ledger and VAT.', 'api' => ['accounts', 'main-cash-transactions', 'petty-cash-transactions', 'cheque-registry', 'cheque-print-formats', 'advance-payments', 'ledger'], 'pages' => ['/dashboard/accounts']],
        'assets' => ['label' => 'Assets & liabilities', 'description' => 'Fixed assets, loans, payables and company valuation.', 'api' => ['assets', 'liabilities', 'valuation'], 'pages' => ['/dashboard/assets']],
        'branches' => ['label' => 'Branches', 'description' => 'More than one branch, with branch-level balances.', 'api' => ['branches'], 'pages' => ['/dashboard/branches']],
        'messages' => ['label' => 'Internal messages', 'description' => 'Chat between staff inside the system.', 'api' => ['messages'], 'pages' => ['/dashboard/messages']],
        'assistant' => ['label' => 'AI assistant', 'description' => 'Questions and shortcuts answered by the built-in assistant.', 'api' => ['assistant'], 'pages' => ['/dashboard/assistant']],
    ];

    /** @return list<string> */
    public static function keys(): array
    {
        return array_keys(self::CATALOGUE);
    }

    /** The feature an API path belongs to ("api/hr/employees" → "hrm"), or null for always-on parts. */
    public static function forApiPath(string $path): ?string
    {
        $first = explode('/', preg_replace('#^api/#', '', trim($path, '/')))[0] ?? '';
        foreach (self::CATALOGUE as $key => $feature) {
            if (in_array($first, $feature['api'], true)) {
                return $key;
            }
        }

        return null;
    }

    /**
     * Features a company may use: its plan's list, then the platform team's per-company overrides.
     * Without a company (the original single-company installation) everything is on.
     *
     * @return list<string>
     */
    public static function enabledFor(?Tenant $tenant): array
    {
        if (!$tenant) {
            return self::keys();
        }

        $plan = Plan::where('code', $tenant->plan)->first();
        $enabled = array_fill_keys($plan ? (array) $plan->features : self::keys(), true);

        foreach ((array) ($tenant->feature_overrides ?? []) as $key => $on) {
            if (array_key_exists($key, self::CATALOGUE)) {
                $enabled[$key] = (bool) $on;
            }
        }

        return array_values(array_filter(self::keys(), fn ($k) => $enabled[$k] ?? false));
    }
}
