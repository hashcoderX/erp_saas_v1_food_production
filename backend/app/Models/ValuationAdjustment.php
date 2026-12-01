<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ValuationAdjustment extends Model
{
    protected $fillable = [
        'reference',
        'company_id',
        'side',
        'line_key',
        'description',
        'effective_date',
        'book_amount',
        'adjusted_amount',
        'basis',
        'evidence_reference',
        'notes',
        'status',
        'created_by',
        'reviewed_by',
        'reviewed_at',
        'review_note',
    ];

    protected $casts = [
        'effective_date' => 'date:Y-m-d',
        'reviewed_at' => 'datetime',
        'book_amount' => 'decimal:2',
        'adjusted_amount' => 'decimal:2',
    ];

    protected $appends = ['difference'];

    /** Market value minus book value: positive raises an asset / a liability. */
    public function getDifferenceAttribute(): float
    {
        return round((float) $this->adjusted_amount - (float) $this->book_amount, 2);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }
}
