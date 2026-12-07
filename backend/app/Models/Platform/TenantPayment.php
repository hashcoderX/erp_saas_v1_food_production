<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One subscription charge for a company (platform database). */
class TenantPayment extends Model
{
    protected $connection = 'platform';

    /** How a payment recorded by the platform team was made (card charges have provider payhere/fake and no method). */
    public const METHODS = [
        'cash' => 'Cash',
        'bank_transfer' => 'Bank transfer',
        'cheque' => 'Cheque',
        'card' => 'Card (in person)',
        'online' => 'Online payment',
        'other' => 'Other',
    ];

    protected $fillable = ['tenant_id', 'order_id', 'amount', 'currency', 'status', 'provider', 'method', 'provider_payment_id', 'message', 'recorded_by', 'period_start', 'period_end'];

    protected function casts(): array
    {
        return [
            'amount' => 'decimal:2',
            'period_start' => 'datetime',
            'period_end' => 'datetime',
        ];
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(PlatformAdmin::class, 'recorded_by');
    }
}
