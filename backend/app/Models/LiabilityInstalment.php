<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LiabilityInstalment extends Model
{
    protected $fillable = [
        'liability_id',
        'instalment_no',
        'due_date',
        'opening_balance',
        'principal_due',
        'interest_due',
        'principal_paid',
        'interest_paid',
        'paid_at',
    ];

    protected $casts = [
        'due_date' => 'date:Y-m-d',
        'paid_at' => 'date:Y-m-d',
        'opening_balance' => 'decimal:2',
        'principal_due' => 'decimal:2',
        'interest_due' => 'decimal:2',
        'principal_paid' => 'decimal:2',
        'interest_paid' => 'decimal:2',
    ];

    protected $appends = ['amount_due', 'amount_paid', 'balance_due', 'status'];

    public function liability(): BelongsTo
    {
        return $this->belongsTo(Liability::class);
    }

    public function getAmountDueAttribute(): float
    {
        return round((float) $this->principal_due + (float) $this->interest_due, 2);
    }

    public function getAmountPaidAttribute(): float
    {
        return round((float) $this->principal_paid + (float) $this->interest_paid, 2);
    }

    public function getBalanceDueAttribute(): float
    {
        return round(max(0, $this->amount_due - $this->amount_paid), 2);
    }

    /** paid | partial | overdue | due */
    public function getStatusAttribute(): string
    {
        if ($this->balance_due <= 0.004) {
            return 'paid';
        }
        if ($this->due_date && $this->due_date->lt(now()->startOfDay())) {
            return 'overdue';
        }

        return $this->amount_paid > 0 ? 'partial' : 'due';
    }
}
