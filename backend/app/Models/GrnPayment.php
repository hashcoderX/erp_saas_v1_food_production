<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class GrnPayment extends Model
{
    protected $fillable = [
        'payment_number',
        'goods_received_note_id',
        'supplier_id',
        'source',
        'payment_type',
        'amount',
        'company_id',
        'bank_account_id',
        'reference',
        'bank_name',
        'cheque_number',
        'cheque_date',
        'payment_date',
        'note',
        'status',
        'requested_by',
        'decided_by',
        'decided_at',
        'decision_note',
        'main_cash_transaction_id',
    ];

    protected $casts = [
        'amount' => 'decimal:2',
        'cheque_date' => 'date:Y-m-d',
        'payment_date' => 'date:Y-m-d',
        'decided_at' => 'datetime',
    ];

    public function grn(): BelongsTo
    {
        return $this->belongsTo(GoodsReceivedNote::class, 'goods_received_note_id');
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function bankAccount(): BelongsTo
    {
        return $this->belongsTo(CompanyBankAccount::class, 'bank_account_id');
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function decider(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decided_by');
    }
}
