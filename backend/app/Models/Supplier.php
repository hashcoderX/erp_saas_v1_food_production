<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Supplier extends Model
{
    protected $fillable = [
        'name',
        'contact_person',
        'email',
        'phone',
        'address',
        'company',
        'vat_registered',
        'vat_number',
        'status',
        'outstanding_balance',
        'directory_supplier_id', // set when added from the Ceylon ERP supplier directory
    ];

    protected $casts = [
        'outstanding_balance' => 'decimal:2',
        'vat_registered' => 'boolean',
        'status' => 'string',
    ];
}
