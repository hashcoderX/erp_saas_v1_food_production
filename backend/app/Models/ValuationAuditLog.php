<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ValuationAuditLog extends Model
{
    public $timestamps = false;

    protected $fillable = [
        'action',
        'subject_type',
        'subject_id',
        'company_id',
        'details',
        'user_id',
        'ip_address',
        'created_at',
    ];

    protected $casts = [
        'details' => 'array',
        'created_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
