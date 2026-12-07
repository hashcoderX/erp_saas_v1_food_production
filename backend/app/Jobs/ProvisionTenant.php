<?php

namespace App\Jobs;

use App\Models\Platform\Tenant;
use App\Services\Tenancy\TenantProvisioner;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;

/** Sets up a newly signed-up company (see TenantProvisioner). */
class ProvisionTenant implements ShouldQueue
{
    use Queueable;

    public int $tries = 1;
    public int $timeout = 900;

    public function __construct(public int $tenantId)
    {
    }

    /** Starts setting up a company, in the way config('tenancy.provision_mode') says. */
    public static function start(int $tenantId): void
    {
        if (config('tenancy.provision_mode') === 'queue') {
            self::dispatch($tenantId);
        } else {
            self::dispatchAfterResponse($tenantId);
        }
    }

    public function handle(TenantProvisioner $provisioner): void
    {
        $tenant = Tenant::find($this->tenantId);
        if ($tenant) {
            $provisioner->provision($tenant);
        }
    }
}
