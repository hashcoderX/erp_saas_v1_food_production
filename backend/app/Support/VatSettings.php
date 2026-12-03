<?php

namespace App\Support;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The company's VAT setting. Prices in the system are VAT inclusive, so the VAT in an amount is
 * amount × rate / (100 + rate).
 */
class VatSettings
{
    private static ?array $cache = null;

    public static function get(): array
    {
        if (self::$cache !== null) {
            return self::$cache;
        }
        $c = Schema::hasColumn('companies', 'vat_registered') ? DB::table('companies')->orderBy('id')->first() : null;

        return self::$cache = [
            'registered' => (bool) ($c->vat_registered ?? false),
            'number' => $c->vat_number ?? null,
            'from' => $c->vat_registered_from ?? null,
            'rate' => (float) ($c->vat_rate ?? 18),
            'filing_period' => $c->vat_filing_period ?? 'monthly',
        ];
    }

    public static function forget(): void
    {
        self::$cache = null;
    }

    /** VAT rate that applies on a date, or null when the company was not VAT registered then. */
    public static function rateOn($date): ?float
    {
        $s = self::get();
        if (!$s['registered'] || $s['rate'] <= 0) {
            return null;
        }
        if ($s['from'] && $date && Carbon::parse($date)->lt(Carbon::parse($s['from'])->startOfDay())) {
            return null;
        }

        return $s['rate'];
    }

    /** The VAT inside a VAT-inclusive amount. */
    public static function vatIn(float $amount, float $rate): float
    {
        return round($amount * $rate / (100 + $rate), 2);
    }
}
