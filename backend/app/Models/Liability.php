<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Liability extends Model
{
    /** Category => default classification. */
    public const CATEGORIES = [
        'Supplier outstanding payments' => 'current',
        'Employee salary payable' => 'current',
        'Tax payable' => 'current',
        'Utility bills payable' => 'current',
        'Short-term loans' => 'current',
        'Customer advances received' => 'current',
        'Long-term bank loans' => 'non_current',
        'Vehicle finance' => 'non_current',
        'Machinery finance' => 'non_current',
        'Long-term lease liabilities' => 'non_current',
        'Long-term director loans' => 'non_current',
        'Other long-term debts' => 'non_current',
    ];

    protected $fillable = [
        'liability_code',
        'name',
        'classification',
        'category',
        'creditor',
        'reference',
        'company_id',
        'original_amount',
        'interest_rate',
        'interest_method',
        'repayment_frequency',
        'start_date',
        'maturity_date',
        'first_payment_date',
        'instalment_amount',
        'outstanding_balance',
        'status',
        'settled_at',
        'notes',
        'created_by',
    ];

    protected $casts = [
        'start_date' => 'date:Y-m-d',
        'maturity_date' => 'date:Y-m-d',
        'first_payment_date' => 'date:Y-m-d',
        'settled_at' => 'date:Y-m-d',
        'original_amount' => 'decimal:2',
        'interest_rate' => 'decimal:3',
        'instalment_amount' => 'decimal:2',
        'outstanding_balance' => 'decimal:2',
    ];

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function instalments(): HasMany
    {
        return $this->hasMany(LiabilityInstalment::class)->orderBy('instalment_no');
    }

    public function payments(): HasMany
    {
        return $this->hasMany(LiabilityPayment::class);
    }
}
