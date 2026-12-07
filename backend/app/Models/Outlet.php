<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class Outlet extends Model
{
    /** company_owned: the factory's own shop, stock moved at no charge. franchise: buys stock at a discount. */
    public const BUSINESS_MODELS = ['company_owned', 'franchise'];

    /** How a franchise outlet pays for the stock it is supplied. */
    public const PAYMENT_TERMS = ['on_delivery', 'credit'];

    protected $fillable = [
        'name',
        'code',
        'manager_name',
        'email',
        'phone',
        'address',
        'status',
        'user_id',
        'business_model',
        'franchise_discount',
        'payment_terms',
        'credit_days',
    ];

    protected $casts = [
        'franchise_discount' => 'float',
        'credit_days' => 'integer',
    ];

    /** Validation rules for how the outlet does business with the factory. */
    public static function businessRules(): array
    {
        return [
            'business_model' => ['required', Rule::in(self::BUSINESS_MODELS)],
            'franchise_discount' => 'nullable|required_if:business_model,franchise|numeric|min:0|max:99.99',
            'payment_terms' => ['nullable', 'required_if:business_model,franchise', Rule::in(self::PAYMENT_TERMS)],
            'credit_days' => 'nullable|required_if:payment_terms,credit|integer|min:1|max:365',
        ];
    }

    public static function businessAttributes(): array
    {
        return [
            'business_model' => 'business model',
            'franchise_discount' => 'franchise discount',
            'payment_terms' => 'payment terms',
            'credit_days' => 'credit days',
        ];
    }

    /** The business model values from a validated request; franchise-only values are cleared for company-owned outlets. */
    public static function businessFrom(array $input): array
    {
        if (($input['business_model'] ?? 'company_owned') !== 'franchise') {
            return ['business_model' => 'company_owned', 'franchise_discount' => null, 'payment_terms' => null, 'credit_days' => null];
        }

        $terms = $input['payment_terms'];

        return [
            'business_model' => 'franchise',
            'franchise_discount' => round((float) $input['franchise_discount'], 2),
            'payment_terms' => $terms,
            'credit_days' => $terms === 'credit' ? (int) $input['credit_days'] : null,
        ];
    }

    public function isFranchise(): bool
    {
        return $this->business_model === 'franchise';
    }

    /** Discount this outlet gets off the selling price, in percent (0 for company-owned outlets). */
    public function supplyDiscount(): float
    {
        return $this->isFranchise() ? (float) $this->franchise_discount : 0.0;
    }

    /** What this outlet is charged for one unit that sells for $sellPrice. */
    public function supplyPrice(float $sellPrice): float
    {
        return round($sellPrice * (1 - $this->supplyDiscount() / 100), 2);
    }

    /** Every outlet gets its POS link when it is added. The key is not fillable, so requests can't choose it. */
    protected static function booted(): void
    {
        static::creating(function (Outlet $outlet) {
            if (empty($outlet->pos_access_key)) {
                $outlet->pos_access_key = self::newPosAccessKey();
            }
        });
    }

    /** A fresh key for the outlet's POS link (/outlet-pos/access/{key}). */
    public static function newPosAccessKey(): string
    {
        return Str::random(32);
    }

    /** The active outlet a POS link points to, or null when the link is unknown or the outlet is switched off. */
    public static function forPosAccessKey(?string $key): ?self
    {
        $key = trim((string) $key);
        if ($key === '' || strlen($key) > 64) {
            return null;
        }

        return self::query()->where('pos_access_key', $key)->where('status', 'active')->first();
    }

    /** The active outlet $user sells at: its own login, or one of its cashiers who is switched on. */
    public static function forPosUser(?User $user): ?self
    {
        if (!$user) {
            return null;
        }

        return static::query()
            ->where('status', 'active')
            ->where(function ($q) use ($user) {
                $q->where('user_id', $user->id)
                    ->orWhereHas('cashiers', fn ($c) => $c->where('user_id', $user->id)->where('status', 'active'));
            })
            ->first();
    }

    /** Whether $user may sign in to this outlet's POS: its own login, or one of its cashiers who is switched on. */
    public function hasPosStaff(User $user): bool
    {
        if ((int) $this->user_id === (int) $user->id) {
            return true;
        }

        return $this->cashiers()->where('user_id', $user->id)->where('status', 'active')->exists();
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    /** The cashiers who sell at this outlet, each at their own counter. */
    public function cashiers(): HasMany
    {
        return $this->hasMany(OutletCashier::class);
    }

    public function sales(): HasMany
    {
        return $this->hasMany(OutletSale::class);
    }
}
