<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class PurchaseOrder extends Model
{
    /** What an order buys: raw materials for production, or finished products bought in to sell. */
    public const TYPES = ['raw_material', 'finished_good'];

    public const TYPE_LABELS = ['raw_material' => 'raw materials', 'finished_good' => 'finished products'];

    /** An order made for goods received without a purchase order (see GRNController::storeDirect). */
    public const SOURCE_DIRECT_GRN = 'direct_grn';

    protected $fillable = [
        'order_number',
        'supplier_id',
        'purchase_type',
        'source',
        'order_date',
        'expected_delivery_date',
        'status',
        'total_amount',
        'notes',
    ];

    protected $casts = [
        'order_date' => 'date',
        'expected_delivery_date' => 'date',
        'total_amount' => 'decimal:2',
    ];

    protected static function boot()
    {
        parent::boot();

        static::creating(function ($purchaseOrder) {
            if (empty($purchaseOrder->order_number)) {
                $purchaseOrder->order_number = static::generateOrderNumber();
            }
        });
    }

    public static function generateOrderNumber(): string
    {
        $year = date('Y');
        $prefix = 'PO' . $year;

        // Get the last order number for this year
        $lastOrder = static::where('order_number', 'like', $prefix . '%')
                          ->orderBy('order_number', 'desc')
                          ->first();

        if ($lastOrder) {
            // Extract the sequential number from the last order number
            $lastNumber = intval(substr($lastOrder->order_number, -4));
            $nextNumber = $lastNumber + 1;
        } else {
            $nextNumber = 1;
        }

        return $prefix . str_pad($nextNumber, 4, '0', STR_PAD_LEFT);
    }

    public function isDirectPurchase(): bool
    {
        return $this->source === self::SOURCE_DIRECT_GRN;
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(PurchaseOrderItem::class);
    }
}
