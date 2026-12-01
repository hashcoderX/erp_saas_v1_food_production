<?php

namespace App\Services\System;

use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Clears the data of one or more system sections (HRM, Production, ...) instead of the whole database.
 *
 * Each section has "records" (day-to-day entries, always cleared) and "setup" (lists the records
 * depend on, such as departments or suppliers, cleared only when asked). Before anything is deleted
 * the plan follows the database's foreign keys: if another section still has rows that would block
 * the delete or be deleted with it, that section is added to the plan and the reason is shown, so
 * nothing outside the confirmed plan is ever removed. Links that the database simply blanks
 * (ON DELETE SET NULL) are listed so the user knows which kept records lose a link.
 */
class SectionReset
{
    /**
     * key => [label, description, records tables, setup tables, setup label].
     * Tables are listed parent first; the delete order is worked out from the foreign keys.
     */
    public const SECTIONS = [
        'hrm' => [
            'label' => 'HRM',
            'description' => 'Employees, their logins, attendance, leave, payroll, wallets and candidates.',
            'records' => [
                'employees' => 'Employees',
                'employee_allowances_deductions' => 'Allowances and deductions',
                'employee_documents' => 'Employee documents',
                'employee_educations' => 'Employee education',
                'employee_experiences' => 'Employee experience',
                'employee_wallets' => 'Employee wallets',
                'attendance' => 'Attendance',
                'biometric_punch_logs' => 'Fingerprint punches',
                'biometric_device_packets' => 'Fingerprint device data',
                'leaves' => 'Leave requests',
                'payrolls' => 'Payrolls',
                'candidates' => 'Candidates',
                'candidate_documents' => 'Candidate documents',
                'candidate_educations' => 'Candidate education',
                'candidate_experiences' => 'Candidate experience',
                'candidate_interviewers' => 'Candidate interviewers',
                'candidate_interviews' => 'Interviews',
                'candidate_interview_participants' => 'Interview participants',
            ],
            'setup' => [
                'departments' => 'Departments',
                'designations' => 'Designations',
                'leave_types' => 'Leave types',
                'payroll_settings' => 'Pay rules',
                'attendance_device_settings' => 'Fingerprint device settings',
            ],
            'setup_label' => 'Departments, designations, leave types, pay rules and fingerprint device settings',
            'files' => [
                'records' => [['local', 'employee-photos'], ['local', 'employee_documents'], ['local', 'cvs'], ['local', 'candidate_photos'], ['local', 'candidate_documents'], ['local', 'appointment_letters'], ['public', 'employee_documents'], ['public', 'cvs'], ['public', 'candidate_photos'], ['public', 'candidate_documents']],
            ],
        ],
        'production' => [
            'label' => 'Production',
            'description' => 'Production plans, production runs, quality checks and packaging.',
            'records' => [
                'production_plans' => 'Production plans',
                'production_orders' => 'Production runs',
                'qc_inspections' => 'Quality checks',
                'packaging_batches' => 'Packaging batches',
                'packaging_batch_materials' => 'Packaging materials used',
            ],
            'setup' => [
                'products' => 'Base products',
                'bom_headers' => 'Recipes',
                'bom_items' => 'Recipe ingredients',
            ],
            'setup_label' => 'Base products and recipes',
        ],
        'purchasing' => [
            'label' => 'Purchasing',
            'description' => 'Purchase orders and GRNs.',
            'records' => [
                'purchase_orders' => 'Purchase orders',
                'purchase_order_items' => 'Purchase order lines',
                'goods_received_notes' => 'GRNs',
                'grn_items' => 'GRN lines',
                'grn_payments' => 'GRN payments',
            ],
            'setup' => [
                'suppliers' => 'Suppliers',
            ],
            'setup_label' => 'Suppliers',
        ],
        'stock' => [
            'label' => 'Stock',
            'description' => 'Sets every item\'s stock to zero and clears stock valuation history.',
            'records' => [
                'valuation_adjustments' => 'Valuation adjustments',
                'valuation_audit_logs' => 'Valuation log',
                'valuation_snapshots' => 'Valuation snapshots',
            ],
            'setup' => [
                'inventory_items' => 'Stock items',
                'inventory_categories' => 'Stock categories',
                'raw_materials' => 'Raw material list',
            ],
            'setup_label' => 'Stock items, categories and the raw material list',
        ],
        'distribution' => [
            'label' => 'Distribution',
            'description' => 'Loads, delivery orders, invoices, customer payments, returns, orders, delivery cash and sales targets.',
            'records' => [
                'loads' => 'Loads',
                'load_items' => 'Load items',
                'load_expenses' => 'Load expenses',
                'load_routes' => 'Load routes',
                'distribution_dos' => 'Delivery orders',
                'distribution_do_items' => 'Delivery order lines',
                'distribution_invoices' => 'Invoices',
                'distribution_invoice_items' => 'Invoice lines',
                'distribution_payments' => 'Customer payments',
                'distribution_returns' => 'Returns',
                'distribution_live_locations' => 'Live locations',
                'orders' => 'Orders',
                'order_items' => 'Order lines',
                'delivery_cash_transactions' => 'Delivery cash',
                'delivery_completion_cash_transfers' => 'Delivery cash handovers',
                'sales_targets' => 'Sales targets',
                'sales_target_products' => 'Sales target products',
                'sales_target_territories' => 'Sales target areas',
            ],
            'setup' => [
                'distribution_customers' => 'Customers',
                'routes' => 'Routes',
                'vehicles' => 'Vehicles',
            ],
            'setup_label' => 'Customers, routes and vehicles',
            'files' => [
                'records' => [['local', 'load-expense-bills'], ['public', 'load-expense-bills']],
            ],
        ],
        'outlets' => [
            'label' => 'Outlets',
            'description' => 'Outlet sales, cash drawers, loyalty customers and stock sent to outlets.',
            'records' => [
                'outlet_sales' => 'Outlet sales',
                'outlet_sale_items' => 'Outlet sale lines',
                'outlet_cash_drawers' => 'Cash drawers',
                'outlet_cash_drawer_sessions' => 'Cash drawer sessions',
                'outlet_cash_drawer_transfers' => 'Cash drawer handovers',
                'outlet_loyalty_customers' => 'Loyalty customers',
                'stock_transfers' => 'Stock sent to outlets',
            ],
            'setup' => [
                'outlets' => 'Outlets',
            ],
            'setup_label' => 'Outlets',
        ],
        'accounts' => [
            'label' => 'Accounts',
            'description' => 'Cash book, petty cash, advance payments, cheques and liabilities. Cash, bank and cheque balances go back to zero.',
            'records' => [
                'main_cash_transactions' => 'Main account entries',
                'petty_cash_transactions' => 'Petty cash entries',
                'advance_payments' => 'Advance payments',
                'cheque_registry_entries' => 'Cheques',
                'liabilities' => 'Liabilities',
                'liability_instalments' => 'Liability instalments',
                'liability_payments' => 'Liability payments',
            ],
            'setup' => [
                'company_bank_accounts' => 'Bank accounts',
                'company_cheque_accounts' => 'Cheque accounts',
                'cheque_print_formats' => 'Cheque print layouts',
            ],
            'setup_label' => 'Bank accounts, cheque accounts and cheque print layouts',
            'files' => [
                'setup' => [['local', 'cheque-formats']],
            ],
        ],
        'assets' => [
            'label' => 'Assets',
            'description' => 'The asset register, its history and attachments.',
            'records' => [
                'assets' => 'Assets',
                'asset_attachments' => 'Asset attachments',
                'asset_events' => 'Asset history',
            ],
            'setup' => [],
            'setup_label' => null,
            'files' => [
                'records' => [['local', 'assets']],
            ],
        ],
    ];

    /** @var array<int, object{t:string,c:string,r:string,d:string}>|null */
    private ?array $foreignKeys = null;

    /** Sections with row counts, for the reset screen. */
    public function overview(): array
    {
        $out = [];
        foreach (self::SECTIONS as $key => $section) {
            $records = $this->countTables(array_keys($section['records']));
            $setup = $this->countTables(array_keys($section['setup']));
            $out[] = [
                'key' => $key,
                'label' => $section['label'],
                'description' => $section['description'],
                'setup_label' => $section['setup_label'],
                'records' => $this->describeCounts($section['records'], $records),
                'setup' => $this->describeCounts($section['setup'], $setup),
                'record_rows' => array_sum($records),
                'setup_rows' => array_sum($setup),
            ];
        }

        return $out;
    }

    /**
     * Work out exactly what a reset of the chosen sections removes.
     *
     * @param  array<int, array{key:string, setup?:bool}>  $chosen
     */
    public function plan(array $chosen, ?int $actorId = null): array
    {
        // group key => reason it is in the plan (null = chosen by the user)
        $groups = [];
        foreach ($chosen as $choice) {
            $key = (string) ($choice['key'] ?? '');
            if (!isset(self::SECTIONS[$key])) {
                throw new RuntimeException("Unknown section: {$key}");
            }
            $groups["{$key}.records"] = null;
            if (!empty($choice['setup']) && !empty(self::SECTIONS[$key]['setup'])) {
                $groups["{$key}.setup"] = null;
            }
        }

        if (!$groups) {
            throw new RuntimeException('Choose at least one section to reset.');
        }

        $owner = $this->tableOwners();

        // Follow the foreign keys until nothing new is pulled in.
        do {
            $added = false;
            $tables = $this->tablesOf(array_keys($groups));
            foreach ($this->foreignKeys() as $fk) {
                if (!in_array($fk->r, $tables, true) || in_array($fk->t, $tables, true) || $fk->d === 'SET NULL') {
                    continue;
                }
                if ($fk->t === 'users' && $fk->r === 'employees') {
                    continue; // employee logins are removed by the HRM reset itself
                }
                if (!Schema::hasTable($fk->t) || !DB::table($fk->t)->whereNotNull($fk->c)->exists()) {
                    continue;
                }
                $group = $owner[$fk->t] ?? null;
                if ($group === null) {
                    throw new RuntimeException("Can't reset: {$fk->t} still uses this data and is not part of any section.");
                }
                if (!array_key_exists($group, $groups)) {
                    $groups[$group] = sprintf(
                        '%s still use %s.',
                        $this->tableLabel($fk->t),
                        strtolower($this->tableLabel($fk->r))
                    );
                    $added = true;
                }
            }
        } while ($added);

        $tables = $this->tablesOf(array_keys($groups));

        // Kept records that only lose a link (ON DELETE SET NULL).
        $linksCleared = [];
        foreach ($this->foreignKeys() as $fk) {
            if ($fk->d !== 'SET NULL' || !in_array($fk->r, $tables, true) || in_array($fk->t, $tables, true)) {
                continue;
            }
            if (!Schema::hasTable($fk->t) || in_array($fk->t, ['users'], true)) {
                continue;
            }
            $n = DB::table($fk->t)->whereNotNull($fk->c)->count();
            if ($n > 0) {
                $linksCleared[] = [
                    'label' => sprintf('%s lose their link to %s', $this->tableLabel($fk->t), strtolower($this->tableLabel($fk->r))),
                    'rows' => $n,
                ];
            }
        }

        $sections = [];
        foreach ($groups as $group => $reason) {
            [$key, $part] = explode('.', $group);
            $section = self::SECTIONS[$key];
            $counts = $this->countTables(array_keys($section[$part]));
            $sections[] = [
                'key' => $key,
                'part' => $part,
                'label' => $section['label'] . ($part === 'setup' ? ' setup' : ''),
                'added_because' => $reason,
                'rows' => array_sum($counts),
                'items' => $this->describeCounts($section[$part], $counts),
            ];
        }

        $logins = in_array('employees', $tables, true)
            ? DB::table('users')->whereNotNull('employee_id')->when($actorId, fn ($q) => $q->where('id', '!=', $actorId))->count()
            : 0;

        $extra = [];
        if (isset($groups['stock.records']) && !isset($groups['stock.setup'])) {
            $extra[] = 'Every stock item is set to zero stock.';
        }
        if (isset($groups['accounts.records'])) {
            $extra[] = 'Cash, bank and cheque balances are set to zero.';
        }
        if ($logins > 0) {
            $extra[] = "{$logins} employee login" . ($logins === 1 ? ' is' : 's are') . ' removed. Your own login is kept.';
        }

        return [
            'groups' => array_keys($groups),
            'sections' => $sections,
            'links_cleared' => $linksCleared,
            'logins_removed' => $logins,
            'also' => $extra,
            'total_rows' => array_sum(array_column($sections, 'rows')),
        ];
    }

    /**
     * Run the reset. $expectedGroups is the plan the user confirmed; if the data changed since and the
     * plan now reaches further, nothing is deleted and the new plan is returned for a fresh confirmation.
     *
     * @param  array<int, array{key:string, setup?:bool}>  $chosen
     * @param  array<int, string>  $expectedGroups
     */
    public function run(array $chosen, array $expectedGroups, User $actor): array
    {
        $plan = $this->plan($chosen, (int) $actor->id);
        $extraGroups = array_diff($plan['groups'], $expectedGroups);
        if ($extraGroups) {
            return ['changed' => true, 'plan' => $plan];
        }

        $groups = $plan['groups'];
        $tables = $this->tablesOf($groups);
        $ordered = $this->deleteOrder($tables);

        DB::transaction(function () use ($groups, $tables, $ordered, $actor) {
            if (in_array('employees', $tables, true)) {
                $this->removeEmployeeLogins($actor);
            }

            // Foreign key checks stay on: the database applies its own cascades and SET NULLs, and a
            // missed dependency stops the whole reset instead of leaving broken records behind.
            foreach ($ordered as $table) {
                DB::table($table)->delete();
            }

            if (in_array('stock.records', $groups, true) && !in_array('stock.setup', $groups, true)) {
                DB::table('inventory_items')->update(['current_stock' => 0, 'updated_at' => now()]);
            }
            if (in_array('accounts.records', $groups, true)) {
                DB::table('companies')->update(['current_cash_balance' => 0, 'current_bank_balance' => 0, 'current_cheque_balance' => 0, 'updated_at' => now()]);
                DB::table('company_bank_accounts')->update(['current_balance' => 0, 'updated_at' => now()]);
                DB::table('company_cheque_accounts')->update(['current_balance' => 0, 'updated_at' => now()]);
            }
        });

        // Outside the transaction: ALTER TABLE commits on its own in MySQL.
        foreach ($tables as $table) {
            try {
                DB::statement("ALTER TABLE `{$table}` AUTO_INCREMENT = 1");
            } catch (\Throwable) {
                // Numbering simply continues from where it was.
            }
        }

        foreach ($groups as $group) {
            [$key, $part] = explode('.', $group);
            foreach (self::SECTIONS[$key]['files'][$part] ?? [] as [$disk, $dir]) {
                try {
                    Storage::disk($disk)->deleteDirectory($dir);
                } catch (\Throwable) {
                    // Leftover files do no harm; the records pointing at them are gone.
                }
            }
        }

        return ['changed' => false, 'plan' => $plan];
    }

    private function removeEmployeeLogins(User $actor): void
    {
        $ids = DB::table('users')->whereNotNull('employee_id')->where('id', '!=', $actor->id)->pluck('id');

        // Your own login stays, just no longer tied to an employee record.
        DB::table('users')->where('id', $actor->id)->update(['employee_id' => null]);

        if ($ids->isEmpty()) {
            return;
        }

        // Role assignments made by a removed login would cascade away with it; keep them for the
        // users that stay by crediting them to the person running the reset.
        DB::table('user_roles')->whereIn('assigned_by', $ids)->whereNotIn('user_id', $ids)->update(['assigned_by' => $actor->id]);
        DB::table('personal_access_tokens')->where('tokenable_type', User::class)->whereIn('tokenable_id', $ids)->delete();
        if (Schema::hasTable('sessions')) {
            DB::table('sessions')->whereIn('user_id', $ids)->delete();
        }
        DB::table('users')->whereIn('id', $ids)->delete();
    }

    /** Children before parents, so every delete passes the foreign key checks. */
    private function deleteOrder(array $tables): array
    {
        $children = array_fill_keys($tables, []);
        foreach ($this->foreignKeys() as $fk) {
            if ($fk->t !== $fk->r && isset($children[$fk->r]) && isset($children[$fk->t])) {
                $children[$fk->r][$fk->t] = true;
            }
        }

        $ordered = [];
        $left = $children;
        while ($left) {
            $ready = array_keys(array_filter($left, fn ($kids) => !array_intersect_key($kids, $left)));
            if (!$ready) {
                $ready = array_keys($left); // a loop between tables; the database will say if it matters
            }
            foreach ($ready as $table) {
                $ordered[] = $table;
                unset($left[$table]);
            }
        }

        return $ordered;
    }

    private function foreignKeys(): array
    {
        return $this->foreignKeys ??= DB::select(
            'SELECT k.TABLE_NAME t, k.COLUMN_NAME c, k.REFERENCED_TABLE_NAME r, rc.DELETE_RULE d
               FROM information_schema.KEY_COLUMN_USAGE k
               JOIN information_schema.REFERENTIAL_CONSTRAINTS rc
                 ON rc.CONSTRAINT_NAME = k.CONSTRAINT_NAME AND rc.CONSTRAINT_SCHEMA = k.TABLE_SCHEMA
              WHERE k.TABLE_SCHEMA = ? AND k.REFERENCED_TABLE_NAME IS NOT NULL',
            [DB::getDatabaseName()]
        );
    }

    private function tableOwners(): array
    {
        $owner = [];
        foreach (self::SECTIONS as $key => $section) {
            foreach (['records', 'setup'] as $part) {
                foreach (array_keys($section[$part]) as $table) {
                    $owner[$table] = "{$key}.{$part}";
                }
            }
        }

        return $owner;
    }

    private function tablesOf(array $groups): array
    {
        $tables = [];
        foreach ($groups as $group) {
            [$key, $part] = explode('.', $group);
            foreach (array_keys(self::SECTIONS[$key][$part]) as $table) {
                if (Schema::hasTable($table)) {
                    $tables[] = $table;
                }
            }
        }

        return array_values(array_unique($tables));
    }

    private function tableLabel(string $table): string
    {
        foreach (self::SECTIONS as $section) {
            if (isset($section['records'][$table])) {
                return $section['records'][$table];
            }
            if (isset($section['setup'][$table])) {
                return $section['setup'][$table];
            }
        }

        return ucfirst(str_replace('_', ' ', $table));
    }

    /** @return array<string, int> */
    private function countTables(array $tables): array
    {
        $counts = [];
        foreach ($tables as $table) {
            $counts[$table] = Schema::hasTable($table) ? DB::table($table)->count() : 0;
        }

        return $counts;
    }

    private function describeCounts(array $labels, array $counts): array
    {
        $out = [];
        foreach ($labels as $table => $label) {
            if (($counts[$table] ?? 0) > 0) {
                $out[] = ['label' => $label, 'rows' => $counts[$table]];
            }
        }

        return $out;
    }
}
