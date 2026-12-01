<?php

namespace App\Support;

use App\Models\SystemSetting;
use Illuminate\Support\Facades\Cache;

/**
 * Selling rules shared by the outlet POS and distribution invoices.
 * The discount limit is the system setting `sales_max_discount_percent` (default 10%).
 * Managers, supervisors, accounts and directors may approve more (see UserAccess::isManager).
 */
class SalesPolicy
{
    public const DEFAULT_MAX_DISCOUNT_PERCENT = 10.0;

    public static function maxDiscountPercent(): float
    {
        return Cache::remember('sales_policy_max_discount', 60, function () {
            $value = SystemSetting::query()->where('key', 'sales_max_discount_percent')->value('value');

            return is_numeric($value) ? max(0.0, min(100.0, (float) $value)) : self::DEFAULT_MAX_DISCOUNT_PERCENT;
        });
    }
}
