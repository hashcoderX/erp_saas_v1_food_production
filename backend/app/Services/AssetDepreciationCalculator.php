<?php

namespace App\Services;

use App\Models\Asset;
use Carbon\Carbon;

/**
 * Depreciation in whole months from the asset's last depreciation date.
 * Shared by the asset register (posting) and the valuation (unposted estimate).
 */
class AssetDepreciationCalculator
{
    /**
     * @return array{months:int, amount:float, from:?string, to:?string}
     */
    public function calculate(Asset $asset, Carbon $asOf): array
    {
        $none = ['months' => 0, 'amount' => 0.0, 'from' => null, 'to' => null];
        if (in_array($asset->category, Asset::NON_DEPRECIABLE_CATEGORIES, true)) {
            return $none;
        }
        $start = Carbon::parse($asset->depreciated_to ?? $asset->purchase_date)->startOfDay();
        $months = $asOf->greaterThan($start) ? (int) floor($start->diffInMonths($asOf)) : 0;
        $book = (float) $asset->book_value;
        $residual = (float) $asset->residual_value;
        $depreciable = max(0.0, $book - $residual);

        if ($months <= 0 || $depreciable <= 0) {
            return $none;
        }

        $lifeMonths = (int) round((float) $asset->useful_life_years * 12);
        $elapsed = (int) floor(Carbon::parse($asset->purchase_date)->diffInMonths($start));
        $remaining = max(0, $lifeMonths - $elapsed);

        if ($asset->depreciation_method === 'declining_balance') {
            $annualRate = (float) ($asset->depreciation_rate ?: (200 / max(1, (float) $asset->useful_life_years)));
            $monthlyFactor = 1 - ($annualRate / 100 / 12);
            $after = $book * pow(max(0, $monthlyFactor), $months);
            $amount = min($depreciable, $book - $after);
        } else {
            if ($remaining <= 0) {
                return $none;
            }
            $months = min($months, $remaining);
            $amount = min($depreciable, $depreciable / $remaining * $months);
        }

        return [
            'months' => $months,
            'amount' => round(max(0, $amount), 2),
            'from' => $start->toDateString(),
            'to' => $start->copy()->addMonthsNoOverflow($months)->toDateString(),
        ];
    }
}
