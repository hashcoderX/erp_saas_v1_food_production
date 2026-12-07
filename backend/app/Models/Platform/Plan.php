<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;

/** A subscription plan: price, how often it is charged, and which ERP features it includes. */
class Plan extends Model
{
    protected $connection = 'platform';

    protected $fillable = ['code', 'name', 'price', 'currency', 'interval_days', 'features', 'is_default', 'is_active'];

    protected function casts(): array
    {
        return [
            'price' => 'decimal:2',
            'interval_days' => 'integer',
            'features' => 'array',
            'is_default' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    public static function default(): ?self
    {
        return self::where('is_default', true)->where('is_active', true)->first();
    }
}
