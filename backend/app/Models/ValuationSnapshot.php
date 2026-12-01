<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

/**
 * A frozen valuation. Snapshots are write-once: later balance changes never alter them.
 */
class ValuationSnapshot extends Model
{
    protected $fillable = [
        'reference',
        'company_id',
        'valuation_date',
        'method',
        'current_assets',
        'non_current_assets',
        'current_liabilities',
        'non_current_liabilities',
        'total_assets',
        'total_liabilities',
        'net_asset_value',
        'adjustments_total',
        'adjusted_net_asset_value',
        'is_complete',
        'breakdown',
        'notes',
        'created_by',
    ];

    protected $casts = [
        'valuation_date' => 'date:Y-m-d',
        'current_assets' => 'decimal:2',
        'non_current_assets' => 'decimal:2',
        'current_liabilities' => 'decimal:2',
        'non_current_liabilities' => 'decimal:2',
        'total_assets' => 'decimal:2',
        'total_liabilities' => 'decimal:2',
        'net_asset_value' => 'decimal:2',
        'adjustments_total' => 'decimal:2',
        'adjusted_net_asset_value' => 'decimal:2',
        'is_complete' => 'boolean',
        'breakdown' => 'array',
    ];

    protected static function booted(): void
    {
        static::updating(function () {
            throw new LogicException('Valuation snapshots cannot be changed once saved.');
        });
        static::deleting(function () {
            throw new LogicException('Valuation snapshots cannot be deleted.');
        });
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
