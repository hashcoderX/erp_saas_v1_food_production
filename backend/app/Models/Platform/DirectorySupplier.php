<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A supplier in the Ceylon ERP supplier directory (platform database). Registers on the public website,
 * is approved by the platform team, and can then be found and added by every company using Ceylon ERP.
 */
class DirectorySupplier extends Model
{
    public const PENDING = 'pending';
    public const APPROVED = 'approved';
    public const REJECTED = 'rejected';
    public const HIDDEN = 'hidden';

    /** What a supplier can offer a food manufacturer. Keys are stored; labels are shown. */
    public const CATEGORIES = [
        'raw_ingredients' => 'Raw ingredients (flour, sugar, oils…)',
        'dairy_eggs' => 'Dairy & eggs',
        'fruit_veg' => 'Fruit, vegetables & coconut',
        'spices' => 'Spices & flavourings',
        'additives' => 'Additives & preservatives',
        'packaging' => 'Packaging & labels',
        'machinery' => 'Machinery & spare parts',
        'cleaning' => 'Cleaning & hygiene',
        'gas_fuel' => 'Gas & fuel',
        'transport' => 'Transport & logistics',
        'services' => 'Services (maintenance, lab testing…)',
        'other' => 'Other',
    ];

    public const ISLAND_WIDE = 'Island-wide';

    /** The 25 districts of Sri Lanka. */
    public const DISTRICTS = [
        'Ampara', 'Anuradhapura', 'Badulla', 'Batticaloa', 'Colombo', 'Galle', 'Gampaha', 'Hambantota', 'Jaffna',
        'Kalutara', 'Kandy', 'Kegalle', 'Kilinochchi', 'Kurunegala', 'Mannar', 'Matale', 'Matara', 'Monaragala',
        'Mullaitivu', 'Nuwara Eliya', 'Polonnaruwa', 'Puttalam', 'Ratnapura', 'Trincomalee', 'Vavuniya',
    ];

    protected $connection = 'platform';

    protected $fillable = [
        'company_name', 'contact_person', 'email', 'phone', 'address', 'district', 'serves', 'categories',
        'description', 'website', 'business_reg_no', 'status', 'review_note', 'reviewed_by', 'reviewed_at', 'signup_ip',
    ];

    protected function casts(): array
    {
        return [
            'serves' => 'array',
            'categories' => 'array',
            'reviewed_at' => 'datetime',
        ];
    }

    public function links(): HasMany
    {
        return $this->hasMany(SupplierLink::class);
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(PlatformAdmin::class, 'reviewed_by');
    }

    /** @return list<string> */
    public function categoryLabels(): array
    {
        return array_values(array_map(fn ($k) => self::CATEGORIES[$k] ?? $k, (array) $this->categories));
    }

    /** What the website, the ERP and the admin all show about a supplier. */
    public function card(): array
    {
        return [
            'id' => $this->id,
            'company_name' => $this->company_name,
            'contact_person' => $this->contact_person,
            'email' => $this->email,
            'phone' => $this->phone,
            'address' => $this->address,
            'district' => $this->district,
            'serves' => array_values((array) $this->serves),
            'categories' => array_values((array) $this->categories),
            'category_labels' => $this->categoryLabels(),
            'description' => $this->description,
            'website' => $this->website,
            'business_reg_no' => $this->business_reg_no,
        ];
    }
}
