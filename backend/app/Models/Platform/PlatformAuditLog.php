<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Something the platform team changed (suspend, extend trial, change features, ...). */
class PlatformAuditLog extends Model
{
    public const UPDATED_AT = null;

    protected $connection = 'platform';

    protected $fillable = ['platform_admin_id', 'tenant_id', 'action', 'details', 'ip'];

    protected function casts(): array
    {
        return ['details' => 'array'];
    }

    public function admin(): BelongsTo
    {
        return $this->belongsTo(PlatformAdmin::class, 'platform_admin_id');
    }

    public static function record(?PlatformAdmin $admin, ?Tenant $tenant, string $action, array $details = []): void
    {
        self::create([
            'platform_admin_id' => $admin?->id,
            'tenant_id' => $tenant?->id,
            'action' => $action,
            'details' => $details ?: null,
            'ip' => request()?->ip(),
        ]);
    }
}
