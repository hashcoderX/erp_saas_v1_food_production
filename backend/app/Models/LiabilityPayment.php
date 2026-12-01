<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class LiabilityPayment extends Model
{
    protected $fillable = [
        'liability_id',
        'payment_date',
        'amount',
        'principal_portion',
        'interest_portion',
        'penalty',
        'payment_method',
        'reference',
        'notes',
        'created_by',
    ];

    protected $casts = [
        'payment_date' => 'date:Y-m-d',
        'amount' => 'decimal:2',
        'principal_portion' => 'decimal:2',
        'interest_portion' => 'decimal:2',
        'penalty' => 'decimal:2',
    ];

    public function liability(): BelongsTo
    {
        return $this->belongsTo(Liability::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
