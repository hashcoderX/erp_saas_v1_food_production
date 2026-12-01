<?php

namespace App\Support;

/**
 * W-17: when more stock is taken out than the system shows, the movement used to be set to zero
 * silently. Sales on the road can't always be stopped, so the movement still goes through, but every
 * shortfall is now recorded in the audit log ("stock_shortage") for the store keeper to investigate.
 */
class StockShortage
{
    /** Records a shortfall when $needed is more than $available. Returns the amount short (0 if none). */
    public static function check(?int $itemId, string $itemName, float $needed, float $available, string $where): float
    {
        $short = round($needed - max($available, 0), 3);
        if ($short <= 0.0005) {
            return 0.0;
        }

        Audit::record(
            'stock_shortage',
            'App\\Models\\InventoryItem',
            "{$itemName}: took {$needed} but the system showed {$available} ({$where}). Short by {$short}.",
            ['inventory_item_id' => $itemId, 'available' => $available],
            ['needed' => $needed, 'short' => $short, 'where' => $where]
        );

        return $short;
    }
}
