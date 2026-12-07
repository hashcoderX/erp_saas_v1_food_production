<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;

/** A business from another industry asking for a customised Ceylon ERP (website /custom-erp, Admin › Custom ERP). */
class CustomErpRequest extends Model
{
    protected $connection = 'platform';

    public const SIZES = ['1-10', '11-50', '51-200', '201-500', '500+'];
    public const TIMELINES = ['asap', '1-3_months', '3-6_months', 'exploring'];
    public const CONTACT_BY = ['phone', 'whatsapp', 'email', 'meeting'];
    public const STATUSES = ['new', 'contacted', 'meeting', 'proposal', 'won', 'lost'];

    public const TIMELINE_LABEL = ['asap' => 'As soon as possible', '1-3_months' => 'In 1 to 3 months', '3-6_months' => 'In 3 to 6 months', 'exploring' => 'Just exploring'];

    protected $fillable = [
        'reference', 'industry', 'company', 'contact_name', 'role', 'email', 'phone', 'country', 'city', 'company_size', 'locations',
        'modules', 'current_system', 'timeline', 'contact_by', 'requirements', 'status', 'admin_notes', 'ip', 'user_agent',
    ];

    protected function casts(): array
    {
        return ['modules' => 'array', 'locations' => 'integer'];
    }

    public static function newReference(): string
    {
        $alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // nothing that is easy to misread (no 0/O, 1/I/L)
        do {
            $ref = 'CUS-';
            for ($i = 0; $i < 6; $i++) {
                $ref .= $alphabet[random_int(0, strlen($alphabet) - 1)];
            }
        } while (self::where('reference', $ref)->exists());

        return $ref;
    }
}
