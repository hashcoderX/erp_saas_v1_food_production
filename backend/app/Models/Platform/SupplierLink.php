<?php

namespace App\Models\Platform;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A company that added a directory supplier to its own supplier list (platform database). */
class SupplierLink extends Model
{
    protected $connection = 'platform';

    protected $fillable = ['directory_supplier_id', 'tenant_id', 'company_database', 'company_name', 'local_supplier_id', 'added_by'];

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(DirectorySupplier::class, 'directory_supplier_id');
    }

    public function tenant(): BelongsTo
    {
        return $this->belongsTo(Tenant::class);
    }
}
