<?php

namespace App\Models;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Stock an outlet sends back to the factory (leftovers at closing, expired or damaged goods).
 * Rows are read and written with the query builder; this class holds the shared rules.
 */
class OutletStockReturn
{
    public const PENDING = 'pending';
    public const RECEIVED = 'received';
    public const CANCELLED = 'cancelled';

    public const REASONS = ['leftover', 'expired', 'damaged', 'other'];

    /** Why units that came back were marked as waste instead of going back into stock. */
    public const WASTE_REASONS = ['damaged', 'expired', 'unusable'];

    public static function tableExists(): bool
    {
        return Schema::hasTable('outlet_stock_returns') && Schema::hasTable('outlet_stock_return_lines');
    }

    /**
     * Per item, what the outlet has sent back (inventory_item_id, returned_qty). It leaves the outlet's
     * stock as soon as it is sent; a cancelled return gives it back. Null when the tables don't exist yet.
     */
    public static function returnedSub(int $outletId): ?Builder
    {
        if (!static::tableExists()) {
            return null;
        }

        return DB::table('outlet_stock_return_lines as rl')
            ->join('outlet_stock_returns as sr', 'sr.id', '=', 'rl.return_id')
            ->where('sr.outlet_id', $outletId)
            ->whereIn('sr.status', [static::PENDING, static::RECEIVED])
            ->groupBy('rl.inventory_item_id')
            ->selectRaw('rl.inventory_item_id, COALESCE(SUM(rl.quantity),0) as returned_qty');
    }

    /** RET-<outlet code>-<yymmdd>-<4 random>, e.g. RET-EHE-261207-7K2Q. */
    public static function newReference(?string $outletCode): string
    {
        $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', (string) $outletCode) ?: 'OUT');
        do {
            $ref = 'RET-' . substr($code, 0, 8) . '-' . now()->format('ymd') . '-' . strtoupper(\Illuminate\Support\Str::random(4));
        } while (DB::table('outlet_stock_returns')->where('reference', $ref)->exists());

        return $ref;
    }
}
