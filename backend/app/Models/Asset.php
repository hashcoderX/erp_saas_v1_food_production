<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Asset extends Model
{
    public const CATEGORIES = [
        'Land',
        'Buildings',
        'Plant & Machinery',
        'Motor Vehicles',
        'Furniture & Fixtures',
        'IT & Electronic Equipment',
        'Tools & Equipment',
        'Intangible Assets',
        'Other',
    ];

    /** Older category names, kept so existing records still map to a valuation line. */
    public const LEGACY_CATEGORY_MAP = [
        'Land & Buildings' => 'Buildings',
        'Furniture & Fittings' => 'Furniture & Fixtures',
        'Office Equipment' => 'IT & Electronic Equipment',
        'Computer Equipment' => 'IT & Electronic Equipment',
        'Kitchen & Production Utensils' => 'Tools & Equipment',
    ];

    /** Land is not depreciated. */
    public const NON_DEPRECIABLE_CATEGORIES = ['Land'];

    /** Statuses that mean the asset has left the business. */
    public const CLOSED_STATUSES = ['disposed', 'sold', 'lost'];

    protected $fillable = [
        'asset_code',
        'name',
        'category',
        'company_id',
        'department_id',
        'supplier_id',
        'responsible_employee_id',
        'purchase_date',
        'purchase_cost',
        'serial_number',
        'useful_life_years',
        'depreciation_method',
        'depreciation_rate',
        'residual_value',
        'current_market_value',
        'book_value',
        'accumulated_depreciation',
        'accumulated_impairment',
        'depreciated_to',
        'condition',
        'status',
        'last_verified_at',
        'disposed_at',
        'notes',
        'created_by',
    ];

    protected $casts = [
        'purchase_date' => 'date:Y-m-d',
        'depreciated_to' => 'date:Y-m-d',
        'last_verified_at' => 'date:Y-m-d',
        'disposed_at' => 'date:Y-m-d',
        'purchase_cost' => 'decimal:2',
        'useful_life_years' => 'decimal:2',
        'depreciation_rate' => 'decimal:2',
        'residual_value' => 'decimal:2',
        'current_market_value' => 'decimal:2',
        'book_value' => 'decimal:2',
        'accumulated_depreciation' => 'decimal:2',
        'accumulated_impairment' => 'decimal:2',
    ];

    public function company(): BelongsTo
    {
        return $this->belongsTo(Company::class);
    }

    public function department(): BelongsTo
    {
        return $this->belongsTo(Department::class);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function responsibleEmployee(): BelongsTo
    {
        return $this->belongsTo(Employee::class, 'responsible_employee_id');
    }

    public function attachments(): HasMany
    {
        return $this->hasMany(AssetAttachment::class);
    }

    public function events(): HasMany
    {
        return $this->hasMany(AssetEvent::class);
    }

    public function isClosed(): bool
    {
        return in_array($this->status, self::CLOSED_STATUSES, true);
    }
}
