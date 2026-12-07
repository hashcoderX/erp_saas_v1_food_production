<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Query\Builder as QueryBuilder;
use Illuminate\Support\Facades\Schema;

/**
 * One line of stock sent from the factory to an outlet. Lines sent together share a transfer_reference.
 * A new transfer is pending until the outlet receives it; only received stock counts at the outlet.
 */
class StockTransfer extends Model
{
    public const PENDING = 'pending';
    public const ACCEPTED = 'accepted';
    public const RETURNED = 'returned';

    protected $fillable = [
        'transfer_reference',
        'inventory_item_id',
        'outlet_id',
        'quantity',
        'status',
        'received_quantity',
        'received_by',
        'received_at',
        'receive_note',
        'business_model',
        'sell_price',
        'discount_percent',
        'unit_price',
        'line_total',
        'notes',
        'transferred_by',
        'transferred_at',
    ];

    protected $casts = [
        'quantity' => 'decimal:2',
        'received_quantity' => 'decimal:2',
        'sell_price' => 'decimal:2',
        'discount_percent' => 'decimal:2',
        'unit_price' => 'decimal:2',
        'line_total' => 'decimal:2',
        'transferred_at' => 'datetime',
        'received_at' => 'datetime',
    ];

    /** Whether the database has the receiving columns (older databases and some tests don't). */
    public static function tracksReceiving(): bool
    {
        // Not cached: each company has its own database, and they may not all be migrated yet.
        return Schema::hasColumn('stock_transfers', 'status');
    }

    /** Limits a stock_transfers query to lines the outlet has received ($alias: table name or alias in the query). */
    public static function onlyReceived(QueryBuilder $query, string $alias = 'stock_transfers'): QueryBuilder
    {
        if (!self::tracksReceiving()) {
            return $query;
        }

        return $query->where(fn ($w) => $w->whereNull("{$alias}.status")->orWhere("{$alias}.status", self::ACCEPTED));
    }

    /** SQL for the quantity a received line added to the outlet's stock: what arrived, or all of it when not noted. */
    public static function receivedQuantitySql(string $alias = 'stock_transfers'): string
    {
        return self::tracksReceiving() ? "COALESCE({$alias}.received_quantity, {$alias}.quantity)" : "{$alias}.quantity";
    }

    public function inventoryItem(): BelongsTo
    {
        return $this->belongsTo(InventoryItem::class, 'inventory_item_id');
    }

    public function outlet(): BelongsTo
    {
        return $this->belongsTo(Outlet::class);
    }

    public function transferredByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'transferred_by');
    }

    public function receivedByUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'received_by');
    }
}
